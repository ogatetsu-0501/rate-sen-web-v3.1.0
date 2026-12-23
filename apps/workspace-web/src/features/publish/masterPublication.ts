import { MAX_PART_ADDITIONS_PER_PUBLICATION, MAX_PUBLISHED_PART_NAME_LENGTH } from "@shared/part-addition-limit.mjs";
import type { PartsData, PartCategory, PartEntry, PlayerRecord } from "@shared/types";
import { canEditPlayer } from "@shared/access";
import { playerDraftBaseKey } from "@workspace/features/workspace-drafts/draftModel";
import type { ActiveWorkspaceDraft, StoredMasterDraft } from "@workspace/features/workspace-drafts/types";
import type { CloudflarePreviewDeploymentStatus, ResolvedMasterPublicationRevision, ScopedMasterPublicationRequest, ValidatePlayerMasterInput } from "./types";

/** 純粋追加か確認し、既存パーツの変更を黙って無視しないようにします。 */
export function collectPartAdditions(previous: PartsData, draft: PartsData): Pick<PartEntry, "type-id" | "name">[] {
  const oldCategories = new Map(previous.categories.map(category => [category["type-id"], category]));
  const oldParts = new Map(previous.parts.map(part => [part["part-id"], part]));
  const nextCategories = new Map(draft.categories.map(category => [category["type-id"], category]));
  const nextParts = new Map(draft.parts.map(part => [part["part-id"], part]));
  const categoryKey = (category: PartCategory) => JSON.stringify([category["type-id"], category.name, category["sort-order"], category.enabled]);
  const partKey = (part: PartEntry) => JSON.stringify([part["part-id"], part["type-id"], part["part-name-id"], part.name, part.enabled]);
  const hasSameCategories = oldCategories.size === nextCategories.size
    && nextCategories.size === draft.categories.length
    && [...oldCategories].every(([id, category]) => {
      const next = nextCategories.get(id);
      return !!next && categoryKey(category) === categoryKey(next);
    });
  const hasSameExistingParts = nextParts.size === draft.parts.length
    && [...oldParts].every(([id, part]) => {
      const next = nextParts.get(id);
      return !!next && partKey(part) === partKey(next);
    });
  if (!hasSameCategories || !hasSameExistingParts) throw new Error("既存種類・パーツの変更は独立追加では公開できません。");
  const additions = draft.parts.filter(part => !oldParts.has(part["part-id"]));
  const hasValidAdditions = !!additions.length && additions.length <= MAX_PART_ADDITIONS_PER_PUBLICATION
    && additions.every(part => oldCategories.has(part["type-id"]) && !!part.enabled && !!part.name.trim());
  if (!hasValidAdditions) throw new Error("公開可能な追加パーツを確認してください。");
  if (additions.some(part => part.name.trim().length > MAX_PUBLISHED_PART_NAME_LENGTH)) {
    throw new Error(`公開する新規パーツ名は${MAX_PUBLISHED_PART_NAME_LENGTH}文字以内にしてください。`);
  }
  // 採番はサーバーの確定値を使用し、端末の仮IDを送信しません。
  return additions.map(part => ({ "type-id": part["type-id"], name: part.name.trim() }));
}


/** 保存済みの下書きから独立公開の入力を作ります。編集途中の画面値は使用しません。 */
export function buildMasterPublicationRequest(draft: StoredMasterDraft, previousParts?: PartsData): ScopedMasterPublicationRequest {
  const { document, value } = draft;
  const base = { "expected-revision": document["base-revision"], "draft-token": document["draft-token"] };
  if (value.kind === "parts") {
    if (!previousParts) throw new Error("公開済みパーツを確認してください。");
    return { ...base, kind: "part-add", additions: collectPartAdditions(previousParts, value.parts) };
  }
  if (value.kind === "notice") {
    const notice = value.notice;
    // 作成・更新日時はサーバーで確定します。nullは明示的な削除です。
    return { ...base, kind: "notice-update", "notice-id": document["record-id"],
      notice: notice ? { "published-on": notice["published-on"], title: notice.title, url: notice.url } : null };
  }
  if (!value.player) {
    if (!value["base-player-key"]) throw new Error("未公開選手の下書きは破棄してください。");
    return { ...base, kind: "player-delete", "player-id": document["record-id"] };
  }
  const kind = value["base-player-key"] ? "player-display-update" : "player-add";
  return { ...base, kind, "player-id": document["record-id"] };
}

/** 本人の固定下書きと一致する確定候補・配信記録だけを再利用します。 */
export function resolveMasterPublicationRevision(draft: ActiveWorkspaceDraft, state: CloudflarePreviewDeploymentStatus): ResolvedMasterPublicationRevision | undefined {
  const baseRevision = draft.document["base-revision"];
  const canRecoverLaterRevision = !!draft["is-publishing"] && !!draft["commit-started"];
  const matches = (record: Pick<CloudflarePreviewDeploymentStatus, "revision" | "draft-token" | "draft-target-id">) =>
    (canRecoverLaterRevision ? record.revision > baseRevision : record.revision === baseRevision + 1)
      && record["draft-token"] === draft.document["draft-token"]
      && record["draft-target-id"] === draft["target-id"];
  const receipt = state["published-draft-receipt"];
  if (receipt && matches(receipt) && state["published-revision"] >= receipt.revision) return { revision: receipt.revision, isPublished: true };
  if (!matches(state)) return undefined;
  const isPublished = state.status === "published" && state["published-revision"] === state.revision;
  return { revision: state.revision, isPublished };
}


/** 公開対象外の変更をFirestoreへ書き込む前に拒否します。 */
export function validatePlayerMasterPublication(input: ValidatePlayerMasterInput): PlayerRecord {
  const { access, value, current } = input;
  const player = value.player;
  if (!player) throw new Error("選手削除は独立公開の対象外です。");
  const isMatchingBase = playerDraftBaseKey(current) === value["base-player-key"];
  if (!isMatchingBase) throw new Error("確定選手情報が変更されています。IDまたは編集内容を確認してください。");
  if (!canEditPlayer(access, player) || (current && !canEditPlayer(access, current))) throw new Error("選手の編集権限がありません。");
  const hasValidName = !!player["player-name"].trim();
  const hasValidDates = Number.isFinite(Date.parse(player["created-at"])) && Number.isFinite(Date.parse(player["updated-at"]));
  if (!hasValidName || !hasValidDates) throw new Error("選手名・登録日時を確認してください。");
  if (!current) {
    const hasLogin = !!player["login-id"] || !!player["firebase-uid"];
    if (hasLogin) throw new Error("ログインID付き選手の個別登録は未対応です。");
    if (player["created-by-uid"] !== access.uid) throw new Error("新規選手の作成者が不正です。");
    return player;
  }
  // 独立表示更新ではレート計算属性・所有者・認証設定を変更しません。
  const protectedFields = ["management-id", "created-by-uid", "created-at", "is-rating-participant",
    "login-id", "firebase-uid", "is-login-enabled"] as const;
  const hasProtectedChange = protectedFields.some(field => current[field] !== player[field]);
  if (hasProtectedChange) throw new Error("計算属性・所有者・ログイン設定の変更は独立公開の対象外です。");
  return player;
}
