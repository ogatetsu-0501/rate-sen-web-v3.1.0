import { doc, getDocFromServer, getDocsFromServer } from "firebase/firestore";
import { workspaceDraftCollection, writeWorkspaceDraft } from "@workspace/features/workspace-drafts/firestoreDrafts";
import { parseTournamentDraft, serializeTournamentDraft } from "./draftModel";
import type { StoredTournamentDraft, TournamentDraftDocument, TournamentDraftInput } from "./types";

const DRAFTS = "tournament-drafts";

/** Firestoreのトランザクションで別端末による更新を検出します。 */
export async function saveTournamentDraft(input: TournamentDraftInput): Promise<TournamentDraftDocument> {
  const tournamentId = input.bundle.tournament["tournament-id"];
  const next: TournamentDraftDocument = {
    version: 1,
    "tournament-id": tournamentId,
    "base-revision": input.baseRevision,
    "draft-token": crypto.randomUUID(),
    "saved-at": new Date().toISOString(),
    payload: serializeTournamentDraft(input.bundle),
  };
  return writeWorkspaceDraft(input.uid, DRAFTS, tournamentId, next,
    value => parseTournamentDraft(value, tournamentId).document, input.expectedToken);
}

/** 明示復元ではオフラインキャッシュでなくサーバーの下書きを取得します。 */
export async function loadTournamentDrafts(uid: string): Promise<StoredTournamentDraft[]> {
  const snapshot = await getDocsFromServer(workspaceDraftCollection(uid, DRAFTS));
  return snapshot.docs.map(record => parseTournamentDraft(record.data(), record.id));
}

/** 公開前に下書きの有無を確認します。通信エラーは未保存扱いにしません。 */
export async function findTournamentDraft(uid: string, tournamentId: string): Promise<StoredTournamentDraft | undefined> {
  const snapshot = await getDocFromServer(doc(workspaceDraftCollection(uid, DRAFTS), tournamentId));
  if (!snapshot.exists()) return undefined;
  return parseTournamentDraft(snapshot.data(), tournamentId);
}

/** 選択された下書き1件だけを最新の状態で読み直します。 */
export async function loadTournamentDraft(uid: string, tournamentId: string): Promise<StoredTournamentDraft> {
  const snapshot = await getDocFromServer(doc(workspaceDraftCollection(uid, DRAFTS), tournamentId));
  if (!snapshot.exists()) throw new Error("一時保存が見つかりません。再取得してください。");
  return parseTournamentDraft(snapshot.data(), tournamentId);
}
