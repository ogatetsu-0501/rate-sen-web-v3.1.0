import { collection, doc, getDocFromServer, runTransaction } from "firebase/firestore";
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
  parse: (value: unknown) => T, expectedToken?: string,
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
    const result = resolveDraftWrite(existing, next, expectedToken);
    if (result === next) transaction.set(reference, { "draft-kind": kind, "target-id": id, document: next });
    return result;
  });
}

export async function saveMasterDraft(input: MasterDraftInput): Promise<MasterDraftDocument> {
  const next: MasterDraftDocument = {
    version: 1, "record-id": input.id, "base-revision": input.baseRevision,
    "draft-token": crypto.randomUUID(), "saved-at": new Date().toISOString(), payload: serializeDraft(input.value),
  };
  return writeWorkspaceDraft(input.uid, input.collection, input.id, next,
    value => parseMasterDraft(value, input.id, input.collection).document, input.expectedToken);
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
    const decision = draftCleanupDecision(active.document, input.id, input.expected);
    if (decision === "deleted") transaction.delete(reference);
    return decision;
  });
}
