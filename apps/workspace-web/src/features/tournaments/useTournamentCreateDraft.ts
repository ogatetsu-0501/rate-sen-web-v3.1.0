import { useCallback, useMemo, useState } from "react";
import { MIN_PARTICIPANTS } from "@shared/constants";
import { currentTimestamp } from "@shared/date";
import type { FinalsAdvanceCounts, FinalsAdvanceMode, PreliminaryGroupName, PreliminaryLeagueCount, PreliminaryMatchCountsByLeagueSize, RatingState, TournamentFormat } from "@shared/types";
import { automaticTournamentPlan } from "@core/tournament-plan";
import { availablePreliminaryMatchCountsForLeagueSize } from "@core/league";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { createEmptyGroupAssignments } from "./blankTournamentTemplate";
import { useBlankLeagueSheets } from "./useBlankLeagueSheets";
import { defaultMatchCountsByLeagueSize, matchCountForSize, participantSelectionLimitForFormat, preliminaryFormOptions } from "./tournamentFormModel";
import {
  drawTournamentGroups,
  nextTournamentParticipants,
  setTournamentGroupSlot,
} from "./tournamentGroupDraft";

interface TournamentCreateDraftOptions {
  ratingStates: Record<string, RatingState>;
  tournaments: TournamentBundle[];
  setError: (message: string) => void;
}

/** 新規大会の入力、参加者の配置、空欄表の準備を管理します。 */
export function useTournamentCreateDraft({ ratingStates, tournaments, setError }: TournamentCreateDraftOptions) {
  const [name, setName] = useState("");
  const [heldOn, setHeldOn] = useState(new Date().toISOString().slice(0, 10));
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [groupAssignments, setGroupAssignments] = useState(() => {
    return createEmptyGroupAssignments(0, 1);
  });
  const [tournamentFormat, setTournamentFormat] = useState<TournamentFormat>("league-and-tournament");
  const [leagueCount, setLeagueCount] = useState<PreliminaryLeagueCount>(1);
  const [matchCountsByLeagueSize, setMatchCountsByLeagueSize] = useState<PreliminaryMatchCountsByLeagueSize>({});
  // 保存形式が求める既定試合数は、自動計画のリーグ別設定から求める。
  const matchCount = Object.values(matchCountsByLeagueSize).at(0) ?? 0;
  const [finalsMode, setFinalsMode] = useState<FinalsAdvanceMode>("standard");
  const [finalsCounts, setFinalsCounts] = useState<FinalsAdvanceCounts>({});
  const [finalsThirdPlaceMatch, setFinalsThirdPlaceMatch] = useState(true);
  const [collectBeyData, setCollectBeyData] = useState(true);
  const [grantsNextPlacementRatingProtection, setGrantsNextPlacementRatingProtection] = useState(false);
  const participantCount = participantIds.length;
  const participantSelectionLimit = participantSelectionLimitForFormat(tournamentFormat);
  const hasPreliminary = tournamentFormat !== "tournament-only";
  const hasFinalTournament = tournamentFormat !== "league-only";
  const { capacities: createLeagueCapacities, availableLeagueCounts, leagueSizes } = useMemo(
    () => preliminaryFormOptions(participantCount, leagueCount, tournamentFormat),
    [participantCount, leagueCount, tournamentFormat],
  );
  const hasValidMatchCounts = !hasPreliminary || leagueSizes.every((leagueSize) => {
    const options = availablePreliminaryMatchCountsForLeagueSize(leagueSize);
    const selectedCount = matchCountForSize(matchCountsByLeagueSize, leagueSize, matchCount);
    return options.includes(selectedCount);
  });

  const { blankLeagueTemplates, setBlankLeagueTemplates, createBlankLeagueSheets, printBlankLeagueSheets } =
    useBlankLeagueSheets({
      hasPreliminary, participantCount, hasValidMatchCounts, leagueCount, matchCount,
      matchCountsByLeagueSize, finalsMode, setError,
    });

  const updateCreateFormat = useCallback((nextParticipantCount: number, requestedFormat: TournamentFormat) => {
    setBlankLeagueTemplates([]);
    if (requestedFormat === "tournament-only") {
      setLeagueCount(1);
      setMatchCountsByLeagueSize({});
      setFinalsMode("standard");
      setFinalsCounts({});
      setGroupAssignments({});
      return;
    }

    const plan = automaticTournamentPlan(nextParticipantCount);
    const selectedLeagueCount = requestedFormat === "league-only"
      ? 1
      : plan["league-count"];
    setLeagueCount(selectedLeagueCount);
    // 単独8人の新規大会は、決勝なしの場合も完全総当たりにします。
    const isSingleEightPlayerLeague = selectedLeagueCount === 1 && nextParticipantCount === 8;
    const useAutomaticCounts = requestedFormat === "league-and-tournament" || isSingleEightPlayerLeague;
    const nextMatchCounts = useAutomaticCounts
      ? plan["match-counts-by-league-size"]
      : defaultMatchCountsByLeagueSize(nextParticipantCount, selectedLeagueCount);
    setMatchCountsByLeagueSize(nextMatchCounts);
    setFinalsMode("standard");
    setFinalsCounts({});
    setGroupAssignments(createEmptyGroupAssignments(nextParticipantCount, selectedLeagueCount));
  }, [setBlankLeagueTemplates]);

  function changeTournamentFormat(nextFormat: TournamentFormat) {
    if (nextFormat === "league-and-tournament") {
      const plan = automaticTournamentPlan(participantCount);
      const automaticFormat = plan["tournament-format"];
      setTournamentFormat(automaticFormat);
      updateCreateFormat(participantCount, automaticFormat);
    } else {
      setTournamentFormat(nextFormat);
      updateCreateFormat(participantCount, nextFormat);
    }
    setError("");
  }

  const toggleParticipant = useCallback((playerId: string) => {
    const nextParticipantIds = nextTournamentParticipants(participantIds, playerId, participantSelectionLimit);
    if (!nextParticipantIds) {
      setError(`参加者は${participantSelectionLimit}名までです。`);
      return;
    }
    setParticipantIds(nextParticipantIds);

    if (tournamentFormat === "tournament-only") {
      setGroupAssignments({});
      setError("");
      return;
    }

    const plan = automaticTournamentPlan(nextParticipantIds.length);
    setTournamentFormat(plan["tournament-format"]);
    updateCreateFormat(
      nextParticipantIds.length,
      plan["tournament-format"],
    );
    setError("");
  }, [participantIds, participantSelectionLimit, tournamentFormat, updateCreateFormat, setError]);

  function assignPlayerToGroupSlot(
    groupName: PreliminaryGroupName,
    slotIndex: number,
    playerId: string,
  ) {
    setGroupAssignments((current) => setTournamentGroupSlot(current, groupName, slotIndex, playerId));
  }

  /**
   * 参加者は組み分け用レート降順を基準に配置し、同レートとリーグ境界だけを抽選します。
   * ボタンを押した時だけ新しいseedを作るため、表示後に勝手に再抽選されません。
   */
  function drawGroupAssignments() {
    if (participantCount < MIN_PARTICIPANTS) {
      setError(`参加者を${MIN_PARTICIPANTS}名以上選択してから抽選してください。`);
      return;
    }
    setGroupAssignments(drawTournamentGroups({
      ids: participantIds, ratingStates, tournaments, leagueCount: leagueCount,
      target: { "tournament-id": "", "held-on": heldOn, "created-at": currentTimestamp() },
      seed: () => `create-draw:${heldOn}:${crypto.randomUUID()}`,
    }));
    setError("");
  }

  function changeFinalsMode(nextMode: FinalsAdvanceMode) {
    setFinalsMode(nextMode);
    setFinalsCounts({});
    setBlankLeagueTemplates([]);
  }

  function resetCreateDraft() {
    setName("");
    setParticipantIds([]);
    setGroupAssignments(createEmptyGroupAssignments(0, 1));
    setTournamentFormat("league-and-tournament");
    setLeagueCount(1);
    setMatchCountsByLeagueSize({});
    setBlankLeagueTemplates([]);
    setFinalsMode("standard");
    setFinalsCounts({});
    setFinalsThirdPlaceMatch(true);
    setCollectBeyData(true);
    setGrantsNextPlacementRatingProtection(false);
  }

  return {
    blankLeagueTemplates,
    createBlankLeagueSheets,
    printBlankLeagueSheets,
    resetCreateDraft,
    formDraft: {
      name,
      setName,
      heldOn,
      setHeldOn,
      participantIds,
      groupAssignments,
      tournamentFormat,
      leagueCount,
      matchCount,
      matchCountsByLeagueSize,
      finalsMode,
      changeFinalsMode,
      finalsCounts,
      setFinalsCounts,
      finalsThirdPlaceMatch,
      setFinalsThirdPlaceMatch,
      collectBeyData,
      setCollectBeyData,
      grantsNextPlacementRatingProtection,
      setGrantsNextPlacementRatingProtection,
      participantCount,
      participantSelectionLimit,
      hasPreliminary,
      hasFinalTournament,
      createLeagueCapacities,
      availableLeagueCounts,
      leagueSizes,
      hasValidMatchCounts,
      changeTournamentFormat,
      toggleParticipant,
      assignPlayerToGroupSlot,
      drawGroupAssignments,
    },
  };
}
