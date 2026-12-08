import { preliminaryAssignmentRatingStates, seedTournamentPlayers, validateTournament } from "@core/index";
import { PRELIMINARY_GROUPS } from "@shared/constants";
import type {
  FinalsAdvanceCounts, FinalsAdvanceMode, PreliminaryLeagueCount, PreliminaryMatchCountsByLeagueSize,
  RatingState, TournamentFormat, TournamentRecord,
} from "@shared/types";
import { configuredFinalsAdvanceCounts, normalizedFinalsMode } from "./tournamentFormModel";
import type { TournamentUpdateInput } from "./types";

interface TournamentUpdateDraft {
  currentTournament: TournamentRecord;
  editTournamentId: string;
  editName: string;
  editHeldOn: string;
  editParticipantIds: string[];
  editTournamentFormat: TournamentFormat;
  editTournamentSeedPlayerIds: string[];
  editLeagueCount: PreliminaryLeagueCount;
  editMatchCount: number;
  editMatchCountsByLeagueSize: PreliminaryMatchCountsByLeagueSize;
  editGroupAssignments: TournamentRecord["preliminary-groups"];
  editFinalsMode: FinalsAdvanceMode;
  editFinalsCounts: FinalsAdvanceCounts;
  editFinalsThirdPlaceMatch: boolean;
  editCollectBeyData: boolean;
  editGrantsNextPlacementRatingProtection: boolean;
  editPlacements: string[];
  editAssignedPlayerIds: string[];
  ratingStates: Record<string, RatingState>;
  previousTournaments: TournamentRecord[];
}

interface PreparedTournamentUpdate {
  nextTournament: TournamentRecord;
  formatChanged: boolean;
  participantsChanged: boolean;
  nextFinalsMode: FinalsAdvanceMode;
  nextFinalsCounts: FinalsAdvanceCounts | undefined;
  nextTournamentSeedPlayerIds: string[];
}

/** 編集内容を確認し、必要な場合だけシードを再計算します。 */
export function prepareTournamentUpdate({
  currentTournament, editTournamentId, editName, editHeldOn, editParticipantIds,
  editTournamentFormat, editTournamentSeedPlayerIds, editLeagueCount, editMatchCount,
  editMatchCountsByLeagueSize, editGroupAssignments, editFinalsMode, editFinalsCounts,
  editFinalsThirdPlaceMatch, editCollectBeyData, editGrantsNextPlacementRatingProtection,
  editPlacements, editAssignedPlayerIds, ratingStates, previousTournaments,
}: TournamentUpdateDraft): PreparedTournamentUpdate | { error: string } {
  const editHasPreliminary = editTournamentFormat !== "tournament-only";
  const editHasFinalTournament = editTournamentFormat !== "league-only";
  const placementPlayerIds = editPlacements.filter((playerId) => !!playerId);
  const hasDuplicatePlacement = new Set(placementPlayerIds).size !== placementPlayerIds.length;
  if (hasDuplicatePlacement) {
    return { error: "ベスト4に同じ選手を複数指定できません。" };
  }
  const hasOutsidePlacement = placementPlayerIds.some((playerId) => {
    return !editParticipantIds.includes(playerId);
  });
  if (hasOutsidePlacement) {
    return { error: "ベスト4は大会参加者から選択してください。" };
  }

  const uniqueEditAssignedPlayerIds = new Set(editAssignedPlayerIds);
  const hasIncompleteEditAssignments = editHasPreliminary && (
    editAssignedPlayerIds.length !== editParticipantIds.length
    || uniqueEditAssignedPlayerIds.size !== editParticipantIds.length
    || editParticipantIds.some((playerId) => !uniqueEditAssignedPlayerIds.has(playerId))
  );
  if (hasIncompleteEditAssignments) {
    return { error: "参加者をA/B/C…の全ての枠へ1人ずつ配置してください。" };
  }

  const oldParticipantKey = [...currentTournament["participant-ids"]].sort().join(":");
  const nextParticipantKey = [...editParticipantIds].sort().join(":");
  const participantsChanged = oldParticipantKey !== nextParticipantKey;
  const currentTournamentFormat = currentTournament["tournament-format"] ?? "league-and-tournament";
  const formatChanged = currentTournamentFormat !== editTournamentFormat;
  const dateChanged = currentTournament["held-on"] !== editHeldOn;

  const nextFinalsMode = editHasFinalTournament
    ? normalizedFinalsMode(editLeagueCount, editFinalsMode)
    : "standard";
  const nextFinalsCounts = editHasPreliminary && editHasFinalTournament
    ? configuredFinalsAdvanceCounts(
      editLeagueCount, nextFinalsMode, editParticipantIds.length, editFinalsCounts,
    )
    : undefined;
  const currentSeedPlayerIds = editTournamentSeedPlayerIds;
  const hasValidCurrentSeeds = currentSeedPlayerIds.length === editParticipantIds.length
    && new Set(currentSeedPlayerIds).size === editParticipantIds.length
    && editParticipantIds.every((playerId) => currentSeedPlayerIds.includes(playerId));
  const shouldReseedTournament = editTournamentFormat === "tournament-only"
    && (formatChanged || participantsChanged || dateChanged || !hasValidCurrentSeeds);

  let nextTournamentSeedPlayerIds: string[] = [];
  if (editTournamentFormat === "tournament-only") {
    if (shouldReseedTournament) {
      const assignmentRatingStates = preliminaryAssignmentRatingStates(
        editParticipantIds,
        ratingStates,
        previousTournaments,
        {
          "tournament-id": editTournamentId,
          "held-on": editHeldOn,
          "created-at": currentTournament["created-at"],
        },
      );
      nextTournamentSeedPlayerIds = seedTournamentPlayers(
        editParticipantIds,
        assignmentRatingStates,
        `edit-tournament-seed:${editTournamentId}:${crypto.randomUUID()}`,
      );
    } else {
      nextTournamentSeedPlayerIds = [...currentSeedPlayerIds];
    }
  }

  const nextTournament: TournamentRecord = {
    ...currentTournament,
    "tournament-name": editName.trim(),
    "held-on": editHeldOn,
    "participant-ids": editParticipantIds,
    "tournament-format": editTournamentFormat,
    "tournament-seed-player-ids": nextTournamentSeedPlayerIds,
    "preliminary-league-count": editLeagueCount,
    "preliminary-match-count": editHasPreliminary ? editMatchCount : 0,
    "preliminary-match-counts-by-league-size": editHasPreliminary ? editMatchCountsByLeagueSize : {},
    "grants-next-placement-rating-protection": editGrantsNextPlacementRatingProtection,
    "preliminary-groups": editHasPreliminary ? editGroupAssignments : {},
    "finals-advance-mode": nextFinalsMode,
    "finals-advance-counts": nextFinalsCounts,
    "finals-third-place-match": editFinalsThirdPlaceMatch,
    "collect-bey-data": editCollectBeyData,
    "placement-player-ids": placementPlayerIds,
  };
  return { nextTournament, formatChanged, participantsChanged, nextFinalsMode, nextFinalsCounts, nextTournamentSeedPlayerIds };
}

/** 表示側が構成変更の確認を出すか判断できるようにし、保存用の入力を作ります。 */
export function buildTournamentUpdateSubmission(
  currentTournament: TournamentRecord,
  { nextTournament, formatChanged, participantsChanged, nextFinalsMode, nextFinalsCounts, nextTournamentSeedPlayerIds }: PreparedTournamentUpdate,
): { structureChanged: boolean; update: TournamentUpdateInput } {
  validateTournament(nextTournament);
  const leagueCountChanged = currentTournament["preliminary-league-count"] !== nextTournament["preliminary-league-count"];
  const matchCountChanged = currentTournament["preliminary-match-count"]
    !== nextTournament["preliminary-match-count"]
    || JSON.stringify(currentTournament["preliminary-match-counts-by-league-size"] ?? {})
      !== JSON.stringify(nextTournament["preliminary-match-counts-by-league-size"] ?? {});
  const finalsModeChanged = currentTournament["finals-advance-mode"] !== nextFinalsMode;
  const finalsCountsChanged = JSON.stringify(currentTournament["finals-advance-counts"] ?? {})
    !== JSON.stringify(nextFinalsCounts ?? {});
  const thirdPlaceChanged = (currentTournament["finals-third-place-match"] !== false)
    !== nextTournament["finals-third-place-match"];
  const groupAssignmentsChanged = PRELIMINARY_GROUPS.some((groupName) => {
    return (currentTournament["preliminary-groups"][groupName] ?? []).join(":")
      !== (nextTournament["preliminary-groups"][groupName] ?? []).join(":");
  });
  const seedChanged = (currentTournament["tournament-seed-player-ids"] ?? []).join(":")
    !== nextTournamentSeedPlayerIds.join(":");
  const structureChanged = formatChanged
    || participantsChanged
    || leagueCountChanged
    || matchCountChanged
    || finalsModeChanged
    || finalsCountsChanged
    || thirdPlaceChanged
    || groupAssignmentsChanged
    || seedChanged;
  return {
    structureChanged,
    update: {
      "tournament-id": currentTournament["tournament-id"],
      "tournament-name": nextTournament["tournament-name"],
      "held-on": nextTournament["held-on"],
      "participant-ids": nextTournament["participant-ids"],
      "tournament-format": nextTournament["tournament-format"] ?? "league-and-tournament",
      "tournament-seed-player-ids": nextTournamentSeedPlayerIds,
      "preliminary-league-count": nextTournament["preliminary-league-count"],
      "preliminary-match-count": nextTournament["preliminary-match-count"],
      "preliminary-match-counts-by-league-size": nextTournament["preliminary-match-counts-by-league-size"] ?? {},
      "grants-next-placement-rating-protection": !!nextTournament["grants-next-placement-rating-protection"],
      "preliminary-groups": nextTournament["preliminary-groups"],
      "finals-advance-mode": nextFinalsMode,
      "finals-advance-counts": nextFinalsCounts,
      "finals-third-place-match": nextTournament["finals-third-place-match"] !== false,
      "collect-bey-data": nextTournament["collect-bey-data"] !== false,
      "placement-player-ids": nextTournament["placement-player-ids"],
    },
  };
}
