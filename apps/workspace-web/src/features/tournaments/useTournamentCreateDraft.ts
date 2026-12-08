import { useMemo, useState } from "react";
import { MAX_TOURNAMENT_ONLY_PARTICIPANTS, PRELIMINARY_GROUPS } from "@shared/constants";
import { currentTimestamp } from "@shared/date";
import type { FinalsAdvanceCounts, FinalsAdvanceMode, PreliminaryLeagueCount, PreliminaryMatchCountsByLeagueSize, RatingState, TournamentFormat } from "@shared/types";
import {
  MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS, assignPreliminaryGroups, automaticTournamentPlan,
  availablePreliminaryLeagueCounts, availablePreliminaryMatchCountsForLeagueSize, leagueCapacitiesFor,
  preliminaryAssignmentRatingStates,
} from "@core/index";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { buildBlankLeagueTemplates, createEmptyGroupAssignments } from "./blankTournamentTemplate";
import { defaultMatchCountsByLeagueSize, matchCountForSize, normalizedFinalsMode, uniqueLeagueSizes } from "./tournamentFormModel";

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
  const [matchCount, setMatchCount] = useState(0);
  const [matchCountsByLeagueSize, setMatchCountsByLeagueSize] = useState<PreliminaryMatchCountsByLeagueSize>({});
  const [finalsMode, setFinalsMode] = useState<FinalsAdvanceMode>("standard");
  const [finalsCounts, setFinalsCounts] = useState<FinalsAdvanceCounts>({});
  const [finalsThirdPlaceMatch, setFinalsThirdPlaceMatch] = useState(true);
  const [collectBeyData, setCollectBeyData] = useState(true);
  const [grantsNextPlacementRatingProtection, setGrantsNextPlacementRatingProtection] = useState(false);
  const participantCount = participantIds.length;
  const participantSelectionLimit = tournamentFormat === "tournament-only"
    ? MAX_TOURNAMENT_ONLY_PARTICIPANTS
    : MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS;
  const hasPreliminary = tournamentFormat !== "tournament-only";
  const hasFinalTournament = tournamentFormat !== "league-only";
  const createLeagueCapacities = leagueCapacitiesFor(participantCount, leagueCount);
  const availableLeagueCounts = useMemo(() => {
    if (!hasPreliminary) {
      return [];
    }
    if (tournamentFormat === "league-only") {
      return [1] as PreliminaryLeagueCount[];
    }
    return availablePreliminaryLeagueCounts(participantCount);
  }, [hasPreliminary, participantCount, tournamentFormat]);
  const leagueSizes = useMemo(() => {
    return hasPreliminary ? uniqueLeagueSizes(participantCount, leagueCount) : [];
  }, [hasPreliminary, participantCount, leagueCount]);
  const [blankLeagueTemplates, setBlankLeagueTemplates] = useState<
    ReturnType<typeof buildBlankLeagueTemplates>
  >([]);
  const hasValidMatchCounts = !hasPreliminary || leagueSizes.every((leagueSize) => {
    const options = availablePreliminaryMatchCountsForLeagueSize(leagueSize);
    const selectedCount = matchCountForSize(matchCountsByLeagueSize, leagueSize, matchCount);
    return options.includes(selectedCount);
  });

  const assignedPlayerIds = useMemo(() => {
    return PRELIMINARY_GROUPS.flatMap((groupName) => {
      return groupAssignments[groupName] ?? [];
    }).filter((playerId) => !!playerId);
  }, [groupAssignments]);
  function updateCreateFormat(
    nextParticipantCount: number,
    requestedFormat = tournamentFormat,
  ) {
    setBlankLeagueTemplates([]);
    if (requestedFormat === "tournament-only") {
      setLeagueCount(1);
      setMatchCount(0);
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
    setMatchCount(Object.values(nextMatchCounts).at(0) ?? 0);
    setFinalsMode("standard");
    setFinalsCounts({});
    setGroupAssignments(createEmptyGroupAssignments(nextParticipantCount, selectedLeagueCount));
  }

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

  function toggleParticipant(playerId: string) {
    const isSelected = participantIds.includes(playerId);
    if (!isSelected && participantIds.length >= participantSelectionLimit) {
      setError(`参加者は${participantSelectionLimit}名までです。`);
      return;
    }
    const nextParticipantIds = isSelected
      ? participantIds.filter((candidateId) => candidateId !== playerId)
      : [...participantIds, playerId];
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
  }

  function assignPlayerToGroupSlot(
    groupName: (typeof PRELIMINARY_GROUPS)[number],
    slotIndex: number,
    playerId: string,
  ) {
    setGroupAssignments((current) => ({
      ...current,
      [groupName]: (current[groupName] ?? []).map((currentPlayerId, currentIndex) => {
        return currentIndex === slotIndex ? playerId : currentPlayerId;
      }),
    }));
  }

  /**
   * 参加者は組み分け用レート降順を基準に配置し、同レートとリーグ境界だけを抽選します。
   * ボタンを押した時だけ新しいseedを作るため、表示後に勝手に再抽選されません。
   */
  function drawGroupAssignments() {
    if (participantCount < 2) {
      setError("参加者を2名以上選択してから抽選してください。");
      return;
    }
    const assignmentRatingStates = preliminaryAssignmentRatingStates(
      participantIds,
      ratingStates,
      tournaments.map((bundle) => bundle.tournament),
      {
        "tournament-id": "",
        "held-on": heldOn,
        "created-at": currentTimestamp(),
      },
    );
    setGroupAssignments(assignPreliminaryGroups(
      participantIds,
      assignmentRatingStates,
      `create-draw:${heldOn}:${crypto.randomUUID()}`,
      leagueCount,
    ));
    setError("");
  }

  function createBlankLeagueSheets() {
    if (!hasPreliminary || !participantCount) {
      setBlankLeagueTemplates([]);
      return;
    }
    if (!hasValidMatchCounts) {
      setError("リーグ人数ごとの予選試合数を確認してください。");
      return;
    }

    try {
      const templates = buildBlankLeagueTemplates(
        participantCount,
        leagueCount,
        matchCount,
        matchCountsByLeagueSize,
        normalizedFinalsMode(leagueCount, finalsMode),
      );
      setBlankLeagueTemplates(templates);
      setError("");
    } catch (caughtError) {
      setBlankLeagueTemplates([]);
      setError(caughtError instanceof Error ? caughtError.message : "総当たり表を作成できませんでした。");
    }
  }

  function printBlankLeagueSheets() {
    document.body.classList.add("print-blank-league-template");
    try {
      window.print();
    } finally {
      document.body.classList.remove("print-blank-league-template");
    }
  }

  function changeLeagueCount(nextLeagueCount: PreliminaryLeagueCount) {
    setLeagueCount(nextLeagueCount);
    const nextMatchCounts = defaultMatchCountsByLeagueSize(participantCount, nextLeagueCount);
    setMatchCountsByLeagueSize(nextMatchCounts);
    setMatchCount(Object.values(nextMatchCounts).at(0) ?? 0);
    setFinalsMode((current) => normalizedFinalsMode(nextLeagueCount, current));
    setFinalsCounts({});
    setGroupAssignments(createEmptyGroupAssignments(participantCount, nextLeagueCount));
    setBlankLeagueTemplates([]);
  }

  function resetCreateDraft() {
    setName("");
    setParticipantIds([]);
    setGroupAssignments(createEmptyGroupAssignments(0, 1));
    setTournamentFormat("league-and-tournament");
    setLeagueCount(1);
    setMatchCount(0);
    setMatchCountsByLeagueSize({});
    setBlankLeagueTemplates([]);
    setFinalsMode("standard");
    setFinalsCounts({});
    setFinalsThirdPlaceMatch(true);
    setCollectBeyData(true);
    setGrantsNextPlacementRatingProtection(false);
  }

  return {
    name,
    setName,
    heldOn,
    setHeldOn,
    participantIds,
    groupAssignments,
    tournamentFormat,
    leagueCount,
    matchCount,
    setMatchCount,
    matchCountsByLeagueSize,
    setMatchCountsByLeagueSize,
    finalsMode,
    setFinalsMode,
    finalsCounts,
    setFinalsCounts,
    finalsThirdPlaceMatch,
    setFinalsThirdPlaceMatch,
    collectBeyData,
    setCollectBeyData,
    grantsNextPlacementRatingProtection,
    setGrantsNextPlacementRatingProtection,
    blankLeagueTemplates,
    setBlankLeagueTemplates,
    participantCount,
    participantSelectionLimit,
    hasPreliminary,
    hasFinalTournament,
    createLeagueCapacities,
    availableLeagueCounts,
    leagueSizes,
    hasValidMatchCounts,
    assignedPlayerIds,
    changeTournamentFormat,
    toggleParticipant,
    assignPlayerToGroupSlot,
    drawGroupAssignments,
    createBlankLeagueSheets,
    printBlankLeagueSheets,
    changeLeagueCount,
    resetCreateDraft,
  };
}
