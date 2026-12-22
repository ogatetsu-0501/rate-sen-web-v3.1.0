import { assignPreliminaryGroups, preliminaryAssignmentRatingStates, seedTournamentPlayers } from "@core/league";
import type { TournamentRecord } from "@shared/types";
import { buildRatingPriorityBracket } from "@core/rating-priority-bracket";
import { configuredFinalsAdvanceCounts, createTournamentId, normalizedFinalsMode } from "./tournamentFormModel";

import { hasCompleteTournamentAssignments } from "./tournamentGroupDraft";
import type { TournamentCreationInput } from "./types";

/** 作成フォームの入力を、公開・保存に使う大会レコードへ変換します。 */
export function buildTournamentCreationRecord({
  name, heldOn, participantIds, groupAssignments, tournamentFormat, ratingPrioritySeeding,
  leagueCount, matchCount, matchCountsByLeagueSize, finalsMode, finalsCounts, finalsThirdPlaceMatch,
  collectBeyData, grantsNextPlacementRatingProtection, ratingStates, previousTournaments, timestamp,
}: TournamentCreationInput): TournamentRecord {
  const hasPreliminary = tournamentFormat !== "tournament-only";
  const hasFinalTournament = tournamentFormat !== "league-only";
  const participantCount = participantIds.length;
  const tournamentId = createTournamentId(heldOn);
  const nextFinalsMode = normalizedFinalsMode(leagueCount, finalsMode);
  const nextFinalsCounts = hasPreliminary && hasFinalTournament
    ? configuredFinalsAdvanceCounts(
      leagueCount, nextFinalsMode, participantCount, finalsCounts,
    )
    : undefined;
  const hasIncompleteAssignments = hasPreliminary && !hasCompleteTournamentAssignments(participantIds, groupAssignments);
  const isTournamentOnly = tournamentFormat === "tournament-only";
  let resolvedGroupAssignments = groupAssignments;
  let tournamentSeedPlayerIds: string[] = [];
  let tournamentSeedSlots: Array<string | null> | undefined;
  // 手動で全員を配置済みなら、レート履歴の参照は抽選ボタン側だけでよい。
  if (hasIncompleteAssignments || isTournamentOnly) {
    const assignmentRatingStates = preliminaryAssignmentRatingStates(
      participantIds,
      ratingStates,
      previousTournaments,
      {
        "tournament-id": tournamentId,
        "held-on": heldOn,
        "created-at": timestamp,
      },
    );
    if (hasIncompleteAssignments) {
      resolvedGroupAssignments = assignPreliminaryGroups(
        participantIds,
        assignmentRatingStates,
        `create-auto:${heldOn}:${crypto.randomUUID()}`,
        leagueCount,
      );
    } else {
      const seed = `tournament-seed:${tournamentId}:${crypto.randomUUID()}`;
      if (ratingPrioritySeeding) {
        const bracket = buildRatingPriorityBracket(participantIds, assignmentRatingStates, seed);
        tournamentSeedPlayerIds = bracket.seedPlayerIds;
        tournamentSeedSlots = bracket.slots;
      } else {
        tournamentSeedPlayerIds = seedTournamentPlayers(participantIds, assignmentRatingStates, seed);
      }
    }
  }

  const tournament: TournamentRecord = {
    "tournament-id": tournamentId,
    "tournament-name": name.trim(),
    "held-on": heldOn,
    "participant-ids": participantIds,
    "tournament-format": tournamentFormat,
    "tournament-seed-player-ids": tournamentSeedPlayerIds,
    ...(tournamentSeedSlots ? { "tournament-seed-slots": tournamentSeedSlots } : {}),
    "preliminary-league-count": leagueCount,
    "preliminary-match-count": hasPreliminary ? matchCount : 0,
    "preliminary-match-counts-by-league-size": hasPreliminary ? matchCountsByLeagueSize : {},
    "grants-next-placement-rating-protection": grantsNextPlacementRatingProtection,
    "finals-advance-mode": hasFinalTournament ? nextFinalsMode : "standard",
    "finals-advance-counts": nextFinalsCounts,
    "finals-third-place-match": finalsThirdPlaceMatch,
    "collect-bey-data": collectBeyData,
    "preliminary-groups": hasPreliminary ? resolvedGroupAssignments : {},
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": timestamp,
    "updated-at": timestamp,
    revision: 1,
  };
  return tournament;
}
