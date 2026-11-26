import { collection, deleteField, doc, getDocFromServer, runTransaction } from "firebase/firestore";
import { getWorkspaceFirebaseClients } from "@workspace/lib/firebase/clients";
import { draftCleanupDecision, parseMasterDraft, resolveDraftWrite, serializeDraft } from "./draftModel";
import type { ActiveWorkspaceDraft, DraftCleanupInput, DraftCleanupResult, DraftCollection, DraftMetadata, MasterDraftCollection, MasterDraftDocument, MasterDraftInput, StoredMasterDraft } from "./types";

const ROOT = "workspace-drafts";

/** ログイン中の本人の領域に限定します。 */
export function workspaceDraftCollection(uid: string, kind: DraftCollection) {
  const { auth, database } = getWorkspaceFirebaseClients();
  if (!uid || auth.currentUser?.uid !== uid) throw new Error("管理者ログインを確認してください。");
  return collection(database, ROOT, uid, kind);
}

/** 固定ドキュメントを使用し、種類をまたぐ同時保存を防ぎます。 */
function activeDraftReference(uid: string) {
  const { auth, database } = getWorkspaceFirebaseClients();
  if (!uid || auth.currentUser?.uid !== uid) throw new Error("管理者ログインを確認してください。");
  return doc(database, ROOT, uid);
}

/** ページ更新時もキャッシュではなくサーバーの状態を取得します。 */
export async function loadActiveWorkspaceDraft(uid: string): Promise<ActiveWorkspaceDraft | undefined> {
  const snapshot = await getDocFromServer(activeDraftReference(uid));
  return snapshot.exists() ? snapshot.data() as ActiveWorkspaceDraft : undefined;
}

/** 同一対象だけ更新でき、別端末の更新はトークンで検出します。 */
export async function writeWorkspaceDraft<T extends DraftMetadata>(
  uid: string, kind: DraftCollection, id: string, next: T,
  parse: (value: unknown) => T, expectedToken?: string, isPublishing = false,
): Promise<T> {
  const reference = activeDraftReference(uid);
  parse(next);
  return runTransaction(reference.firestore, async transaction => {
    const current = await transaction.get(reference);
    const active = current.exists() ? current.data() as ActiveWorkspaceDraft : undefined;
    if (active && (active["draft-kind"] !== kind || active["target-id"] !== id)) {
      throw new Error("別の一時保存があります。確定または破棄してください。");
    }
    const existing = active ? parse(active.document) : undefined;
    // 公開ロックは一つの処理だけが取得できます。同一内容でも別端末には渡しません。
    if (active?.["is-publishing"]) throw new Error("公開処理中です。公開状態を確認してください。");
    // 取得済みの下書きからだけ新しい基準を設定できるようにします。
    const result = resolveDraftWrite(existing, next, expectedToken);
    if (isPublishing) {
      if (existing && existing["draft-token"] !== expectedToken) throw new Error("一時保存が更新されています。再読み込みしてください。");
      // 内容が同じ場合も新しいトークンを発行し、以前の処理によるロック操作を防ぎます。
      transaction.set(reference, { "draft-kind": kind, "target-id": id, document: next, "is-publishing": true, "commit-started": false });
      return next;
    }
    if (result === next) transaction.set(reference, { "draft-kind": kind, "target-id": id, document: next, "is-publishing": false });
    return result;
  });
}

export async function saveMasterDraft(input: MasterDraftInput): Promise<MasterDraftDocument> {
  const next: MasterDraftDocument = {
    version: 1, "record-id": input.id, "base-revision": input.baseRevision,
    "draft-token": crypto.randomUUID(), "saved-at": new Date().toISOString(), payload: serializeDraft(input.value),
    ...(input.baseTargetKey ? { "base-target-key": input.baseTargetKey } : {}),
  };
  return writeWorkspaceDraft(input.uid, input.collection, input.id, next,
    value => parseMasterDraft(value, input.id, input.collection).document, input.expectedToken, input.isPublishing);
}

/** 既存の一覧呼び出しも最大1件に統一します。 */
export async function loadMasterDrafts(uid: string, kind: MasterDraftCollection): Promise<StoredMasterDraft[]> {
  const active = await loadActiveWorkspaceDraft(uid);
  return active?.["draft-kind"] === kind ? [parseMasterDraft(active.document, active["target-id"], kind)] : [];
}
export async function loadMasterDraft(uid: string, kind: MasterDraftCollection, id: string): Promise<StoredMasterDraft> {
  const active = await loadActiveWorkspaceDraft(uid);
  if (active?.["draft-kind"] !== kind || active["target-id"] !== id) throw new Error("一時保存が見つかりません。再取得してください。");
  return parseMasterDraft(active.document, id, kind);
}

/** 確定または明示破棄時、取得済みの内容と一致する場合だけ削除します。 */
export async function deleteMatchingWorkspaceDraft(input: DraftCleanupInput): Promise<DraftCleanupResult> {
  const reference = activeDraftReference(input.uid);
  return runTransaction(reference.firestore, async transaction => {
    const current = await transaction.get(reference);
    if (!current.exists()) return "missing";
    const active = current.data() as ActiveWorkspaceDraft;
    if (active["draft-kind"] !== input.collection || active["target-id"] !== input.id) return "changed";
    if (active["is-publishing"] && !input.allowPublishing) return "changed";
    const decision = draftCleanupDecision(active.document, input.id, input.expected);
    if (decision !== "deleted") return decision;
    // 配信成功後だけ選手原本の確定トークンと下書きを同時に解除します。
    if (input.collection === "player-drafts" && active["commit-started"]) {
      const playerRef = doc(reference.firestore, "players", input.id);
      const player = await transaction.get(playerRef);
      if (player.data()?.["publication-draft-token"] !== input.expected["draft-token"]) return "changed";
      transaction.update(playerRef, { "publication-draft-token": deleteField() });
    }
    transaction.delete(reference);
    return decision;
  });
}

/** 確定送信前のロックだけを変更します。再取得されたロックには触れません。 */
export async function transitionPublicationLock(input: DraftCleanupInput, action: "commit" | "release", proposalId?: string): Promise<boolean> {
  const reference = activeDraftReference(input.uid);
  return runTransaction(reference.firestore, async transaction => {
    const current = await transaction.get(reference);
    if (!current.exists()) return false;
    const active = current.data() as ActiveWorkspaceDraft;
    const isPreparing = active["is-publishing"] && active["commit-started"] === false;
    const isMatching = active["draft-kind"] === input.collection && active["target-id"] === input.id
      && draftCleanupDecision(active.document, input.id, input.expected) === "deleted";
    if (!isPreparing || !isMatching) return false;
    // 確定開始とロック解除は排他的です。解除が先なら確定要求を送信できません。
    if (action === "commit") {
      if (!proposalId) throw new Error("公開申請IDがありません。");
      transaction.update(reference, { "commit-started": true, "proposal-id": proposalId });
    }
    else transaction.update(reference, { "is-publishing": false });
    return true;
  });
}
