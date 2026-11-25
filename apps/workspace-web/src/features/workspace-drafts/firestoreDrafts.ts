import { collection, doc, getDocFromServer, getDocsFromServer, runTransaction } from "firebase/firestore";
import { getWorkspaceFirebaseClients } from "@workspace/lib/firebase/clients";
import { draftCleanupDecision, parseMasterDraft, resolveDraftWrite, serializeDraft } from "./draftModel";
import type { DraftCleanupInput, DraftCleanupResult, DraftCollection, DraftMetadata, MasterDraftCollection, MasterDraftDocument, MasterDraftInput, StoredMasterDraft } from "./types";

const ROOT = "workspace-drafts";

/** ログイン中の本人の領域に限定します。 */
export function workspaceDraftCollection(uid: string, kind: DraftCollection) {
  const { auth, database } = getWorkspaceFirebaseClients();
  if (!uid || auth.currentUser?.uid !== uid) throw new Error("管理者ログインを確認してください。");
  return collection(database, ROOT, uid, kind);
}

/** トランザクション内で現在のトークンを照合して書き込みます。 */
export async function writeWorkspaceDraft<T extends DraftMetadata>(
  uid: string, kind: DraftCollection, id: string, next: T,
  parse: (value: unknown) => T, expectedToken?: string,
): Promise<T> {
  const reference = doc(workspaceDraftCollection(uid, kind), id);
  parse(next);
  return runTransaction(reference.firestore, async transaction => {
    const current = await transaction.get(reference);
    const existing = current.exists() ? parse(current.data()) : undefined;
    const result = resolveDraftWrite(existing, next, expectedToken);
    if (result === next) transaction.set(reference, next);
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

/** キャッシュではなくサーバーから復元対象を取得します。 */
export async function loadMasterDrafts(uid: string, kind: MasterDraftCollection): Promise<StoredMasterDraft[]> {
  const snapshot = await getDocsFromServer(workspaceDraftCollection(uid, kind));
  return snapshot.docs.map(record => parseMasterDraft(record.data(), record.id, kind));
}
export async function loadMasterDraft(uid: string, kind: MasterDraftCollection, id: string): Promise<StoredMasterDraft> {
  const snapshot = await getDocFromServer(doc(workspaceDraftCollection(uid, kind), id));
  if (!snapshot.exists()) throw new Error("一時保存が見つかりません。再取得してください。");
  return parseMasterDraft(snapshot.data(), id, kind);
}

/** R2確定が確認できた呼び出し元からのみ利用する、冪等な条件付き削除です。
 * 他端末で変更された下書きは削除せず、通信失敗時は同じ条件で再試行できます。
 */
export async function deleteMatchingWorkspaceDraft(input: DraftCleanupInput): Promise<DraftCleanupResult> {
  const reference = doc(workspaceDraftCollection(input.uid, input.collection), input.id);
  return runTransaction(reference.firestore, async transaction => {
    const current = await transaction.get(reference);
    const value = current.exists() ? current.data() : undefined;
    const decision = draftCleanupDecision(value, input.id, input.expected);
    if (decision === "deleted") transaction.delete(reference);
    return decision;
  });
}
