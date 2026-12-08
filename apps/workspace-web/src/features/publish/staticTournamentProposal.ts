import type { TournamentBundle } from "@workspace/types/workspaceType";
import type { StaticTournamentRequest } from "./types";

/** 固定済み大会下書きの内容と対象revisionを使い、計算・確定へ同一申請を送ります。 */
export function staticTournamentProposal(bundle: TournamentBundle, revision: number, tournamentRevision: number, draftToken: string): StaticTournamentRequest {
  return { "expected-revision": revision, "expected-tournament-revision": tournamentRevision, "draft-token": draftToken,
    tournament: { ...bundle.tournament, revision: tournamentRevision + 1 }, matches: bundle.matches };
}

