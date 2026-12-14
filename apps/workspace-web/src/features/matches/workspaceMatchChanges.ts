import { derivePlacements } from "@core/bracket";
import { PRELIMINARY_ROUND } from "@shared/constants";
import { currentTimestamp } from "@shared/date";
import type { MatchRecord, TournamentRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { ensureNextFinalMatch } from "@workspace/lib/finalsProgression";

/** 結果更新後、確定順位の再評価または次の決勝カードの生成を行います。 */
export function applyWorkspaceMatchResult(targetBundle: TournamentBundle, match: MatchRecord): TournamentBundle {
  let updatedBundle: TournamentBundle = {
    ...targetBundle,
    matches: targetBundle.matches.map((candidate) => {
      return candidate["match-id"] === match["match-id"] ? match : candidate;
    }),
  };

  if (updatedBundle.tournament["finalized-at"]) {
    const placements = derivePlacements(updatedBundle.tournament, updatedBundle.matches);
    const expectedPlacementCount = Math.min(
      4,
      updatedBundle.tournament["participant-ids"].length,
    );
    updatedBundle = {
      ...updatedBundle,
      tournament: {
        ...updatedBundle.tournament,
        ...(placements.length === expectedPlacementCount
          ? { "placement-player-ids": placements }
          : {}),
        "updated-at": currentTimestamp(),
        revision: updatedBundle.tournament.revision + 1,
      },
    };
    return updatedBundle;
  }

  const tournamentFormat = updatedBundle.tournament["tournament-format"] ?? "league-and-tournament";
  const hasNoPreliminaryRound = tournamentFormat === "tournament-only";
  const hasConfirmedPreliminary = Boolean(updatedBundle.tournament["preliminary-finalized-at"]);
  const canAdvanceFinalTournament = hasNoPreliminaryRound || hasConfirmedPreliminary;
  const isFinalMatchResult = match["round-name"] !== PRELIMINARY_ROUND;

  return canAdvanceFinalTournament && isFinalMatchResult
    ? ensureNextFinalMatch(updatedBundle)
    : updatedBundle;
}

export function finalizeWorkspacePreliminary(
  existing: TournamentBundle, tournament: TournamentRecord, matches: MatchRecord[],
): TournamentBundle {
  const protectedTournament: TournamentRecord = {
    ...tournament,
    "created-by-uid": existing.tournament["created-by-uid"],
  };
  return ensureNextFinalMatch({ tournament: protectedTournament, matches });
}

export function finalizeWorkspaceTournament(existing: TournamentBundle): TournamentBundle {
  const placements = derivePlacements(existing.tournament, existing.matches);
  const expectedPlacementCount = Math.min(
    4,
    existing.tournament["participant-ids"].length,
  );
  if (placements.length !== expectedPlacementCount) {
    throw new Error("決勝トーナメントの結果を確認してください。");
  }
  const timestamp = currentTimestamp();
  const finalizedTournament: TournamentRecord = {
    ...existing.tournament,
    "placement-player-ids": placements,
    "finalized-at": timestamp,
    "updated-at": timestamp,
    revision: existing.tournament.revision + 1,
  };
  return { tournament: finalizedTournament, matches: existing.matches };
}
