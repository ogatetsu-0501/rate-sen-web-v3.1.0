import { preliminaryAssignmentRatingStates, seedTournamentPlayers } from "@core/league";
import { validateTournament } from "@core/validation";
import { buildRatingPriorityBracket } from "@core/rating-priority-bracket";
import { isRatingPriorityBracketSlots } from "@shared/tournament-seed-slots.mjs";
import type { TournamentRecord } from "@shared/types";
import { tournamentStructureChanged } from "./tournamentEditApplication";
import { participantKey } from "./tournamentEditingModel";
import { configuredFinalsAdvanceCounts, normalizedFinalsMode } from "./tournamentFormModel";
import type { PreparedTournamentUpdate, TournamentUpdateDraft, TournamentUpdateInput, TournamentUpdatePreparationResult, TournamentUpdateSubmission } from "./types";
import { hasCompleteTournamentAssignments } from "./tournamentGroupDraft";

/** 編集内容を確認し、必要な場合だけシードを再計算します。 */
export function prepareTournamentUpdate({
  currentTournament, editTournamentId, editName, editHeldOn, editParticipantIds,
  editTournamentFormat, editTournamentSeedPlayerIds, editRatingPrioritySeeding, editLeagueCount, editMatchCount,
  editMatchCountsByLeagueSize, editGroupAssignments, editFinalsMode, editFinalsCounts,
  editFinalsThirdPlaceMatch, editCollectBeyData, editGrantsNextPlacementRatingProtection,
  editPlacements, ratingStates, previousTournaments,
}: TournamentUpdateDraft): TournamentUpdatePreparationResult {
  const hasPreliminary = editTournamentFormat !== "tournament-only";
  const hasFinalTournament = editTournamentFormat !== "league-only";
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

  // 保存先は配列の順番が順位なので、途中の空欄を詰めると下位の選手が繰り上がります。
  const firstEmptyRank = editPlacements.indexOf("");
  if (firstEmptyRank !== -1 && firstEmptyRank < placementPlayerIds.length) {
    return { error: "ベスト4は1位から順に選択してください。" };
  }

  const hasIncompleteEditAssignments = hasPreliminary && !hasCompleteTournamentAssignments(editParticipantIds, editGroupAssignments);
  if (hasIncompleteEditAssignments) {
    return { error: "参加者をA/B/C…の全ての枠へ1人ずつ配置してください。" };
  }

  const oldParticipantKey = participantKey(currentTournament["participant-ids"]);
  const nextParticipantKey = participantKey(editParticipantIds);
  const hasChangedParticipants = oldParticipantKey !== nextParticipantKey;
  const currentTournamentFormat = currentTournament["tournament-format"] ?? "league-and-tournament";
  const hasChangedFormat = currentTournamentFormat !== editTournamentFormat;
  const hasChangedDate = currentTournament["held-on"] !== editHeldOn;

  const nextFinalsMode = hasFinalTournament
    ? normalizedFinalsMode(editLeagueCount, editFinalsMode)
    : "standard";
  const nextFinalsCounts = hasPreliminary && hasFinalTournament
    ? configuredFinalsAdvanceCounts(
      editLeagueCount, nextFinalsMode, editParticipantIds.length, editFinalsCounts,
    )
    : undefined;
  const currentSeedPlayerIds = editTournamentSeedPlayerIds;
  const hasValidCurrentSeeds = currentSeedPlayerIds.length === editParticipantIds.length
    && new Set(currentSeedPlayerIds).size === editParticipantIds.length
    && editParticipantIds.every((playerId) => currentSeedPlayerIds.includes(playerId));
  const isTournamentOnly = editTournamentFormat === "tournament-only";
  const currentSlots = currentTournament["tournament-seed-slots"];
  const useRatingPriority = editRatingPrioritySeeding ?? (currentSlots !== undefined);
  const hasChangedSeedInputs = hasChangedFormat || hasChangedParticipants || hasChangedDate
    || useRatingPriority !== (currentSlots !== undefined);
  const hasValidCurrentSlots = !useRatingPriority || isRatingPriorityBracketSlots(currentSlots, editParticipantIds);
  const shouldReseedTournament = isTournamentOnly && (hasChangedSeedInputs || !hasValidCurrentSeeds || !hasValidCurrentSlots);

  let nextTournamentSeedPlayerIds: string[] = [];
  let nextTournamentSeedSlots: Array<string | null> | undefined;
  if (isTournamentOnly) {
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
      const seed = `edit-tournament-seed:${editTournamentId}:${crypto.randomUUID()}`;
      if (useRatingPriority) {
        const bracket = buildRatingPriorityBracket(editParticipantIds, assignmentRatingStates, seed);
        nextTournamentSeedPlayerIds = bracket.seedPlayerIds;
        nextTournamentSeedSlots = bracket.slots;
      } else {
        nextTournamentSeedPlayerIds = seedTournamentPlayers(editParticipantIds, assignmentRatingStates, seed);
      }
    } else {
      nextTournamentSeedPlayerIds = [...currentSeedPlayerIds];
      if (useRatingPriority && currentSlots) nextTournamentSeedSlots = [...currentSlots];
    }
  }

  const nextTournament: TournamentRecord = {
    ...currentTournament,
    "tournament-name": editName.trim(),
    "held-on": editHeldOn,
    "participant-ids": editParticipantIds,
    "tournament-format": editTournamentFormat,
    "tournament-seed-player-ids": nextTournamentSeedPlayerIds,
    "tournament-seed-slots": nextTournamentSeedSlots,
    "preliminary-league-count": editLeagueCount,
    "preliminary-match-count": hasPreliminary ? editMatchCount : 0,
    "preliminary-match-counts-by-league-size": hasPreliminary ? editMatchCountsByLeagueSize : {},
    "grants-next-placement-rating-protection": editGrantsNextPlacementRatingProtection,
    "preliminary-groups": hasPreliminary ? editGroupAssignments : {},
    "finals-advance-mode": nextFinalsMode,
    "finals-advance-counts": nextFinalsCounts,
    "finals-third-place-match": editFinalsThirdPlaceMatch,
    "collect-bey-data": editCollectBeyData,
    "placement-player-ids": placementPlayerIds,
  };
  return { nextTournament, nextFinalsMode, nextFinalsCounts, nextTournamentSeedPlayerIds };
}

/** 表示側が構成変更の確認を出すか判断できるようにし、保存用の入力を作ります。 */
export function buildTournamentUpdateSubmission(
  currentTournament: TournamentRecord,
  { nextTournament, nextFinalsMode, nextFinalsCounts, nextTournamentSeedPlayerIds }: PreparedTournamentUpdate,
): TournamentUpdateSubmission {
  validateTournament(nextTournament);
  const update: TournamentUpdateInput = {
    "tournament-id": currentTournament["tournament-id"],
    "tournament-name": nextTournament["tournament-name"],
    "held-on": nextTournament["held-on"],
    "participant-ids": nextTournament["participant-ids"],
    "tournament-format": nextTournament["tournament-format"] ?? "league-and-tournament",
    "tournament-seed-player-ids": nextTournamentSeedPlayerIds,
    "tournament-seed-slots": nextTournament["tournament-seed-slots"],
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
  };
  return { structureChanged: tournamentStructureChanged(currentTournament, update), update };
}
