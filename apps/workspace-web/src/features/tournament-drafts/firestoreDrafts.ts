import { collection, doc, getDocFromServer, getDocsFromServer, runTransaction } from "firebase/firestore";
import { getWorkspaceFirebaseClients } from "@workspace/lib/firebase/clients";
import { parseTournamentDraft, resolveDraftWrite, serializeTournamentDraft } from "./draftModel";
import type { StoredTournamentDraft, TournamentDraftDocument, TournamentDraftInput } from "./types";

const ROOT = "workspace-drafts";
const DRAFTS = "tournament-drafts";

/** 本人専用コレクションを使い、全管理者の下書きを横断取得しません。 */
function getDraftCollection(uid: string) {
  const { auth, database } = getWorkspaceFirebaseClients();
  if (!uid || auth.currentUser?.uid !== uid) throw new Error("管理者ログインを確認してください。");
  return collection(database, ROOT, uid, DRAFTS);
}

/** Firestoreのトランザクションで別端末による更新を検出します。 */
export async function saveTournamentDraft(input: TournamentDraftInput): Promise<TournamentDraftDocument> {
  const tournamentId = input.bundle.tournament["tournament-id"];
  const reference = doc(getDraftCollection(input.uid), tournamentId);
  const next: TournamentDraftDocument = {
    version: 1,
    "tournament-id": tournamentId,
    "base-revision": input.baseRevision,
    "draft-token": crypto.randomUUID(),
    "saved-at": new Date().toISOString(),
    payload: serializeTournamentDraft(input.bundle),
  };
  // 書き込み前にも読み込み側と同じ形式検証を行います。
  parseTournamentDraft(next, tournamentId);
  return runTransaction(reference.firestore, async transaction => {
    const current = await transaction.get(reference);
    const existing = current.exists() ? parseTournamentDraft(current.data(), tournamentId).document : undefined;
    const result = resolveDraftWrite(existing, next, input.expectedToken);
    if (result === next) transaction.set(reference, next);
    return result;
  });
}

/** 明示復元ではオフラインキャッシュでなくサーバーの下書きを取得します。 */
export async function loadTournamentDrafts(uid: string): Promise<StoredTournamentDraft[]> {
  const snapshot = await getDocsFromServer(getDraftCollection(uid));
  return snapshot.docs.map(record => parseTournamentDraft(record.data(), record.id));
}

/** 選択された下書き1件だけを最新の状態で読み直します。 */
export async function loadTournamentDraft(uid: string, tournamentId: string): Promise<StoredTournamentDraft> {
  const snapshot = await getDocFromServer(doc(getDraftCollection(uid), tournamentId));
  if (!snapshot.exists()) throw new Error("一時保存が見つかりません。再取得してください。");
  return parseTournamentDraft(snapshot.data(), tournamentId);
}
