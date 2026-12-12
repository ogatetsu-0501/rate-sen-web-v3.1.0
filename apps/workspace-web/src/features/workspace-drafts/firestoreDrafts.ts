import { doc, getDocFromServer, runTransaction } from "firebase/firestore";
import { getWorkspaceFirebaseClients } from "@workspace/lib/firebase/clients";
import { draftCleanupDecision, masterDraftCollectionFor, parseMasterDraft, resolveDraftWrite, serializeDraft } from "./draftModel";
import type { ActiveWorkspaceDraft, DraftCleanupInput, DraftCleanupResult, DraftCollection, DraftMetadata, MasterDraftCollection, MasterDraftDocument, MasterDraftInput, PublicationLockTransition, StoredMasterDraft } from "./types";

const ROOT = "workspace-drafts";

// 新規書込だけを絞り、旧形式の読み取りは ActiveWorkspaceDraft のままにします。
type NewDraftRecord = Pick<ActiveWorkspaceDraft, "draft-kind" | "target-id" | "document"> & (
  | { "is-publishing": false; "commit-started"?: never; "proposal-id"?: never }
  | { "is-publishing": true; "commit-started": false; "proposal-id"?: never }
);

type PublicationLockPatch =
  | { "is-publishing": false; "commit-started"?: never; "proposal-id"?: never }
  | { "is-publishing"?: never; "commit-started": true; "proposal-id": string };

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
      transaction.set(reference, {
        "draft-kind": kind, "target-id": id, document: next, "is-publishing": true, "commit-started": false,
      } satisfies NewDraftRecord);
      return next;
    }
    if (result === next) {
      transaction.set(reference, {
        "draft-kind": kind, "target-id": id, document: next, "is-publishing": false,
      } satisfies NewDraftRecord);
    }
    return result;
  });
}

export async function saveMasterDraft(input: MasterDraftInput): Promise<MasterDraftDocument> {
  const collection = masterDraftCollectionFor(input.value);
  const next: MasterDraftDocument = {
    version: 1, "record-id": input.id, "base-revision": input.baseRevision,
    "draft-token": crypto.randomUUID(), "saved-at": new Date().toISOString(), payload: serializeDraft(input.value),
    ...(input.baseTargetKey ? { "base-target-key": input.baseTargetKey } : {}),
  };
  return writeWorkspaceDraft(input.uid, collection, input.id, next,
    value => parseMasterDraft(value, input.id, collection).document, input.expectedToken, input.isPublishing);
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
    // Static Assets版は選手原本をFirestoreに書かないため、下書きだけを削除します。
    // 旧確定トークンが残る場合は現行Firestore Rulesが削除を拒否します。移行前に解消が必要です。
    transaction.delete(reference);
    return decision;
  });
}

/** 確定送信前のロックだけを変更します。再取得されたロックには触れません。 */
export async function transitionPublicationLock(input: DraftCleanupInput, ...[action, proposalId]: PublicationLockTransition): Promise<boolean> {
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
      transaction.update(reference, { "commit-started": true, "proposal-id": proposalId } satisfies PublicationLockPatch);
    }
    else transaction.update(reference, { "is-publishing": false } satisfies PublicationLockPatch);
    return true;
  });
}
