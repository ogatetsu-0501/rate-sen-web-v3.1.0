import { loadActiveWorkspaceDraft, writeWorkspaceDraft } from "@workspace/features/workspace-drafts/firestoreDrafts";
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
    ...(input.baseTargetKey ? { "base-target-key": input.baseTargetKey } : {}),
  };
  return writeWorkspaceDraft(input.uid, DRAFTS, tournamentId, next,
    value => parseTournamentDraft(value, tournamentId).document, input.expectedToken, input.isPublishing);
}

/** 明示復元ではオフラインキャッシュでなくサーバーの下書きを取得します。 */
export async function loadTournamentDrafts(uid: string): Promise<StoredTournamentDraft[]> {
  const active = await loadActiveWorkspaceDraft(uid);
  return active?.["draft-kind"] === DRAFTS ? [parseTournamentDraft(active.document, active["target-id"])] : [];
}

/** 公開前に下書きの有無を確認します。通信エラーは未保存扱いにしません。 */
export async function findTournamentDraft(uid: string, tournamentId: string): Promise<StoredTournamentDraft | undefined> {
  const active = await loadActiveWorkspaceDraft(uid);
  if (active?.["draft-kind"] !== DRAFTS || active["target-id"] !== tournamentId) return undefined;
  return parseTournamentDraft(active.document, tournamentId);
}

/** 選択された下書き1件だけを最新の状態で読み直します。 */
export async function loadTournamentDraft(uid: string, tournamentId: string): Promise<StoredTournamentDraft> {
  const draft = await findTournamentDraft(uid, tournamentId);
  if (!draft) throw new Error("一時保存が見つかりません。再取得してください。");
  return draft;
}
