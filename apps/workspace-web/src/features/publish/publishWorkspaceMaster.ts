import { publicationFailureMessage, PlayerDeletionRejected } from "./publicationTransportFailure";
import { releaseUncommittedPublicationDraft, releasePublicationReservation } from "./publicationCleanup";
import { loadPublishedPartsData } from "@workspace/features/parts/partsStore";
import { draftTargetKey, parseMasterDraft } from "@workspace/features/workspace-drafts/draftModel";
import { deleteMatchingWorkspaceDraft, loadActiveWorkspaceDraft, saveMasterDraft, transitionPublicationLock } from "@workspace/features/workspace-drafts/firestoreDrafts";
import type { DraftCleanupInput, MasterDraftCollection } from "@workspace/features/workspace-drafts/types";
import { buildMasterPublicationRequest, resolveMasterPublicationRevision } from "./masterPublication";
import {
  loadStaticPublicationStatus, publishStaticMaster, reconcileStaticPublication, reserveStaticDraft,
} from "./staticPublicationClient";
import type { PublishWorkspaceMasterOptions } from "./types";

interface PrepareMasterPublicationOptions {
  state: Awaited<ReturnType<typeof loadStaticPublicationStatus>>;
  draft: ReturnType<typeof parseMasterDraft>;
  kind: MasterDraftCollection;
  id: string;
  revision: number;
  isRecovering: boolean;
  loadConfirmedWorkspace: PublishWorkspaceMasterOptions["loadConfirmedWorkspace"];
}

/** 予約前に公開版と更新対象を照合し、送信する入力を準備します。 */
async function prepareMasterPublication({
  state, draft, kind, id, revision, isRecovering, loadConfirmedWorkspace,
}: PrepareMasterPublicationOptions) {
  const expectedRevision = isRecovering ? state.revision : revision;
  if (expectedRevision < revision) throw new Error("公開基準が不正です。");
  if (state.status !== "published") throw new Error("公開状態を確認してください。");
  const previousParts = kind === "parts-drafts" ? await loadPublishedPartsData() : undefined;
  // 確定開始後は下書きトークンを変更しません。別の公開が先行した場合も対象を照合します。
  if (isRecovering && expectedRevision > revision && kind !== "player-drafts") {
    const published = await loadConfirmedWorkspace();
    if (published.state !== "ready" || published.data["cloudflare-preview-revision"] !== expectedRevision) {
      throw new Error("最新の公開基準を確認できません。");
    }
    const parts = previousParts ?? await loadPublishedPartsData();
    const targetKey = await draftTargetKey({ kind, id, base: { revision: expectedRevision, data: published.data, parts } });
    if (targetKey !== draft.document["base-target-key"]) throw new Error("同じ編集対象が変更されています。一時保存は保持しています。");
  }
  // ロック取得前に独立公開の対象外の変更を拒否します。
  const input = buildMasterPublicationRequest(draft, previousParts);
  return { expectedRevision, input };
}

/** 編集中のマスター下書きだけを固定し、公開結果と同じトークンを照合後に下書きを整理します。 */
export async function publishWorkspaceMaster({
  apiBaseUrl, uid, expectedDraftToken, getIdToken, assertCanManageGlobal, loadConfirmedWorkspace, refreshData,
  onActiveDraft, onDraftToken, onStatus, onError,
}: PublishWorkspaceMasterOptions): Promise<void> {
  let publicationLock: DraftCleanupInput | undefined;
  let hasCommitStarted = false;
  let reservationToken: string | undefined;
  let reservationAuthToken: string | undefined;
  let rejectedDeletion: { lock: DraftCleanupInput; revision: number } | undefined;
  try {
    const active = await loadActiveWorkspaceDraft(uid);
    if (!active || active["draft-kind"] === "tournament-drafts") {
      throw new Error("公開するマスターを一時保存してください。");
    }
    // 保存直後も復旧時も、操作対象とサーバー上の下書きが一致する場合だけ公開します。
    if (!expectedDraftToken || active.document["draft-token"] !== expectedDraftToken) {
      throw new Error("別端末で一時保存が更新されています。再読み込みしてください。");
    }
    const kind = active["draft-kind"];
    if (kind !== "player-drafts") assertCanManageGlobal();
    const id = active["target-id"];
    const draft = parseMasterDraft(active.document, id, kind);
    const revision = draft.document["base-revision"];
    const token = await getIdToken();
    let state = await loadStaticPublicationStatus(apiBaseUrl, token);
    if (state.status === "activation-uncertain") state = await reconcileStaticPublication(apiBaseUrl, token);
    const existing = resolveMasterPublicationRevision(active, state);
    // 手動再操作時に最新の公開基準を復元します。自動公開は行いません。
    const needsRebase = !active["is-publishing"] && state.status === "published" && state.revision > revision;
    if (needsRebase) {
      if (expectedDraftToken !== draft.document["draft-token"]) throw new Error("別端末で一時保存が変更されています。再読み込みしてください。");
      await refreshData();
      onStatus("最新の公開基準に更新しました。内容を確認してもう一度公開してください。");
      return;
    }
    let nextRevision: number;
    let isPublished = false;
    let fixed = active;

    // 応答を失っても、確定済み候補または配信済み記録を優先します。
    if (existing && active["is-publishing"] && active["commit-started"]) {
      nextRevision = existing.revision;
      isPublished = existing.isPublished;
    } else {
      // 先行公開中なら、固定下書きを変更せず停止します。
      reservationAuthToken = token;
      const isRecovering = !!active["is-publishing"] && !!active["commit-started"];
      const { expectedRevision, input } = await prepareMasterPublication({
        state, draft, kind, id, revision, isRecovering, loadConfirmedWorkspace,
      });
      if (active["is-publishing"]) {
        if (!active["commit-started"] || active["proposal-id"] !== draft.document["draft-token"]) {
          throw new Error("別端末で公開準備中です。再読み込みしてください。");
        }
      } else {
        // 画面に読み込んだ下書きとサーバーの下書きが一致する場合だけ固定します。
        if (expectedDraftToken !== draft.document["draft-token"]) {
          throw new Error("別端末で一時保存が更新されています。再読み込みしてください。");
        }
        const saved = await saveMasterDraft({
          uid: uid, id, value: draft.value, baseRevision: revision,
          baseTargetKey: draft.document["base-target-key"],
          expectedToken: draft.document["draft-token"], isPublishing: true,
        });
        publicationLock = { uid: uid, collection: kind, id, expected: saved };
        fixed = { "draft-kind": kind, "target-id": id, document: saved,
          "is-publishing": true, "commit-started": false };
        onActiveDraft(fixed);
        onDraftToken(`${kind}:${id}`, saved["draft-token"]);
        // 固定トークンで予約し、下書きの確定開始を記録する前に排他制御を取得します。
        reservationToken = saved["draft-token"];
        await reserveStaticDraft(apiBaseUrl, token, expectedRevision, reservationToken);
        // マスター公開には別の申請IDがないため、固定下書きトークンを申請IDとして使用します。
        const canCommit = await transitionPublicationLock(publicationLock, "commit", saved["draft-token"]);
        if (!canCommit) throw new Error("公開準備が取り消されました。再読み込みしてください。");
        hasCommitStarted = true;
        fixed = { ...fixed, "commit-started": true, "proposal-id": saved["draft-token"] };
        onActiveDraft(fixed);
        input["draft-token"] = saved["draft-token"];
      }
      // 再試行時も同じ固定トークンで予約し、Worker側で下書きと確定原本を照合します。
      if (isRecovering) {
        reservationToken = fixed.document["draft-token"];
        await reserveStaticDraft(apiBaseUrl, token, expectedRevision, reservationToken);
      }
      onStatus("一時保存したマスターをStatic Assetsへ確定しています…");
      input["expected-revision"] = expectedRevision;
      if (input.kind === "player-delete") rejectedDeletion = {
        lock: { uid, collection: kind, id, expected: fixed.document, allowPublishing: true },
        revision: expectedRevision,
      };
      const result = await publishStaticMaster(apiBaseUrl, token, input);
      nextRevision = result.revision;
      isPublished = result.status === "published" && result["published-revision"] === nextRevision;
    }

    if (!isPublished) throw new Error("配信完了を確認できません。公開を再試行してください。");
    // 配信成功後も固定した下書きと一致する場合だけ削除します。
    const cleanup = await deleteMatchingWorkspaceDraft({
      uid: uid, collection: kind, id, expected: fixed.document, allowPublishing: true,
    });
    await refreshData();
    onStatus(cleanup === "changed"
      ? `公開リビジョン ${nextRevision} の配信が完了しました。別端末の下書きを保持しました。`
      : `公開リビジョン ${nextRevision} の配信が完了しました。`);
  } catch (caughtError) {
    // 明確な削除拒否だけ、配信版が変わらず予約が解放された場合に固定削除下書きを破棄。
    // 通信・配信結果不明時は既存の復旧処理を維持し、勝手に別の操作を開始しません。
    if (caughtError instanceof PlayerDeletionRejected && rejectedDeletion && reservationAuthToken) {
      await releasePublicationReservation(apiBaseUrl, reservationAuthToken, reservationToken);
      try {
        const state = await loadStaticPublicationStatus(apiBaseUrl, reservationAuthToken);
        if (state.status === "published" && state.revision === rejectedDeletion.revision
          && state["published-revision"] === state.revision && state["publication-reserved"] === false
          && state["published-draft-receipt"]?.["draft-token"] !== rejectedDeletion.lock.expected["draft-token"]) {
          const cleanup = await deleteMatchingWorkspaceDraft(rejectedDeletion.lock);
          if (cleanup !== "changed") await refreshData();
        }
      } catch { /* 照合失敗時は固定下書きを維持 */ }
    }
    // 確定開始前だけ解除し、通信結果が不明な確定済み下書きは保持します。
    await releaseUncommittedPublicationDraft({
      lock: publicationLock, hasCommitStarted, onActiveDraft, onStatus,
    });
    onError(publicationFailureMessage(caughtError, "マスター公開に失敗しました。"));
  } finally {
    await releasePublicationReservation(apiBaseUrl, reservationAuthToken, reservationToken);
  }
}
