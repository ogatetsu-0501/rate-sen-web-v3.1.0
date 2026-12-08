import {
  assignPreliminaryGroups,
  preliminaryAssignmentRatingStates,
  seedTournamentPlayers,
} from "@core/index";
import type {
  FinalsAdvanceCounts, FinalsAdvanceMode, PreliminaryLeagueCount, PreliminaryMatchCountsByLeagueSize,
  RatingState, TournamentFormat, TournamentRecord,
} from "@shared/types";
import { configuredFinalsAdvanceCounts, createTournamentId, normalizedFinalsMode } from "./tournamentFormModel";

interface TournamentCreationInput {
  name: string;
  heldOn: string;
  participantIds: string[];
  assignedPlayerIds: string[];
  groupAssignments: TournamentRecord["preliminary-groups"];
  tournamentFormat: TournamentFormat;
  leagueCount: PreliminaryLeagueCount;
  matchCount: number;
  matchCountsByLeagueSize: PreliminaryMatchCountsByLeagueSize;
  finalsMode: FinalsAdvanceMode;
  finalsCounts: FinalsAdvanceCounts;
  finalsThirdPlaceMatch: boolean;
  collectBeyData: boolean;
  grantsNextPlacementRatingProtection: boolean;
  ratingStates: Record<string, RatingState>;
  previousTournaments: TournamentRecord[];
  timestamp: string;
}

/** 作成フォームの入力を、公開・保存に使う大会レコードへ変換します。 */
export function buildTournamentCreationRecord({
  name, heldOn, participantIds, assignedPlayerIds, groupAssignments, tournamentFormat,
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
  const uniqueAssignedPlayerIds = new Set(assignedPlayerIds);
  const hasIncompleteAssignments = hasPreliminary && (
    assignedPlayerIds.length !== participantCount
    || uniqueAssignedPlayerIds.size !== participantCount
    || participantIds.some((playerId) => !uniqueAssignedPlayerIds.has(playerId))
  );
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
  const resolvedGroupAssignments = hasPreliminary && hasIncompleteAssignments
    ? assignPreliminaryGroups(
        participantIds,
        assignmentRatingStates,
        `create-auto:${heldOn}:${crypto.randomUUID()}`,
        leagueCount,
      )
    : groupAssignments;
  const tournamentSeedPlayerIds = tournamentFormat === "tournament-only"
    ? seedTournamentPlayers(
        participantIds,
        assignmentRatingStates,
        `tournament-seed:${tournamentId}:${crypto.randomUUID()}`,
      )
    : [];

  const tournament: TournamentRecord = {
    "tournament-id": tournamentId,
    "tournament-name": name.trim(),
    "held-on": heldOn,
    "participant-ids": participantIds,
    "tournament-format": tournamentFormat,
    "tournament-seed-player-ids": tournamentSeedPlayerIds,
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
