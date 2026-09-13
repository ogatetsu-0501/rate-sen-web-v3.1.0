import { useEffect, useMemo, useState, type FormEvent } from "react";
import { PRELIMINARY_GROUPS, PRELIMINARY_ROUND } from "@shared/constants";
import { currentTimestamp } from "@shared/date";
import type {
  FinalsAdvanceMode,
  MatchRecord,
  PlayerRecord,
  PreliminaryLeagueCount,
  PreliminaryMatchCountsByLeagueSize,
  RatingState,
  TournamentFormat,
  TournamentRecord,
} from "@shared/types";
import {
  assignPreliminaryGroups,
  availablePreliminaryLeagueCounts,
  availablePreliminaryMatchCountsForLeagueSize,
  buildPreliminarySchedule,
  defaultPreliminaryMatchCountForLeagueSize,
  leagueCapacitiesFor,
  preliminaryLeagueSizeKey,
  preliminaryAssignmentRatingStates,
  seedTournamentPlayers,
  validateTournament,
} from "@core/index";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { LeagueSheet } from "@workspace/features/export/LeagueSheet";
import {
  buildBlankLeagueTemplates,
  createEmptyGroupAssignments,
} from "./blankTournamentTemplate";
import {
  participantSlotLabel,
  preliminaryLeagueDisplayName,
} from "./preliminaryDisplay";
import type { TournamentUpdateInput } from "./types";

interface TournamentsViewProps {
  players: PlayerRecord[];
  ratingStates: Record<string, RatingState>;
  tournaments: TournamentBundle[];
  isBusy: boolean;
  onCreate: (bundle: TournamentBundle) => Promise<void>;
  onOpen: (tournamentId: string) => void;
  onDelete: (bundle: TournamentBundle) => Promise<void>;
  onUpdate: (input: TournamentUpdateInput) => Promise<void>;
}

const LEAGUE_COUNT_OPTIONS: PreliminaryLeagueCount[] = [1, 2, 3];

const TOURNAMENT_FORMAT_LABELS: Record<TournamentFormat, string> = {
  "league-and-tournament": "総当たり＋トーナメント",
  "league-only": "総当たりのみ",
  "tournament-only": "トーナメントのみ",
};

function createTournamentId(heldOn: string): string {
  const datePart = heldOn.replaceAll("-", "") || "undated";
  return `tournament-${datePart}-${crypto.randomUUID().slice(0, 8)}`;
}

function nextLeagueCount(
  participantCount: number,
  currentLeagueCount: PreliminaryLeagueCount,
): PreliminaryLeagueCount {
  const availableLeagueCounts = availablePreliminaryLeagueCounts(participantCount);
  return availableLeagueCounts.includes(currentLeagueCount)
    ? currentLeagueCount
    : availableLeagueCounts.at(0) ?? 1;
}

function normalizedFinalsMode(
  leagueCount: PreliminaryLeagueCount,
  finalsMode: FinalsAdvanceMode,
): FinalsAdvanceMode {
  return leagueCount === 1 ? "standard" : finalsMode;
}

function formatCapacityPreview(
  participantCount: number,
  leagueCount: PreliminaryLeagueCount,
): string {
  if (!participantCount) {
    return "参加予定人数を入力するとリーグ人数を表示します。";
  }
  const capacities = leagueCapacitiesFor(participantCount, leagueCount);
  return capacities
    .map((capacity, index) => {
      const groupName = PRELIMINARY_GROUPS[index];
      return `${preliminaryLeagueDisplayName(leagueCount, groupName)} ${capacity}名`;
    })
    .join(" / ");
}


function uniqueLeagueSizes(participantCount: number, leagueCount: PreliminaryLeagueCount): number[] {
  return [...new Set(leagueCapacitiesFor(participantCount, leagueCount))].sort((left, right) => right - left);
}

function defaultMatchCountsByLeagueSize(
  participantCount: number,
  leagueCount: PreliminaryLeagueCount,
): PreliminaryMatchCountsByLeagueSize {
  const counts: PreliminaryMatchCountsByLeagueSize = {};
  for (const size of uniqueLeagueSizes(participantCount, leagueCount)) {
    counts[preliminaryLeagueSizeKey(size)] = defaultPreliminaryMatchCountForLeagueSize(size);
  }
  return counts;
}

function legacyMatchCountsByLeagueSize(
  participantCount: number,
  leagueCount: PreliminaryLeagueCount,
  fallback: number,
): PreliminaryMatchCountsByLeagueSize {
  return Object.fromEntries(
    uniqueLeagueSizes(participantCount, leagueCount).map((size) => [
      preliminaryLeagueSizeKey(size),
      fallback,
    ]),
  );
}

function matchCountForSize(
  counts: PreliminaryMatchCountsByLeagueSize,
  size: number,
  fallback: number,
): number {
  return counts[preliminaryLeagueSizeKey(size)] ?? fallback;
}

function tournamentMatchCountSummary(tournament: TournamentRecord): string {
  const sizes = uniqueLeagueSizes(
    tournament["participant-ids"].length,
    tournament["preliminary-league-count"],
  );
  return sizes.map((size) => {
    const count = matchCountForSize(
      tournament["preliminary-match-counts-by-league-size"] ?? {},
      size,
      tournament["preliminary-match-count"],
    );
    return `${size}名:${count}試合`;
  }).join(" / ");
}

function tournamentStructureLabel(tournament: TournamentRecord): string {
  const tournamentFormat = tournament["tournament-format"] ?? "league-and-tournament";
  if (tournamentFormat === "tournament-only") {
    return "トーナメントのみ";
  }
  if (tournamentFormat === "league-only") {
    return `総当たりのみ / ${tournamentMatchCountSummary(tournament)}`;
  }
  return `${tournament["preliminary-league-count"]}リーグ / ${tournamentMatchCountSummary(tournament)} / 決勝あり`;
}
/** 大会作成、参加者選択、リーグ編成・試合数・決勝方式の設定を行います。 */
export function TournamentsView({
  players,
  ratingStates,
  tournaments,
  isBusy,
  onCreate,
  onOpen,
  onDelete,
  onUpdate,
}: TournamentsViewProps) {
  const [name, setName] = useState("");
  const [heldOn, setHeldOn] = useState(new Date().toISOString().slice(0, 10));
  const [participantCount, setParticipantCount] = useState(0);
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [groupAssignments, setGroupAssignments] = useState(() => {
    return createEmptyGroupAssignments(0, 1);
  });
  const [tournamentFormat, setTournamentFormat] = useState<TournamentFormat>("league-and-tournament");
  const [leagueCount, setLeagueCount] = useState<PreliminaryLeagueCount>(1);
  const [matchCount, setMatchCount] = useState(0);
  const [matchCountsByLeagueSize, setMatchCountsByLeagueSize] = useState<PreliminaryMatchCountsByLeagueSize>({});
  const [finalsMode, setFinalsMode] = useState<FinalsAdvanceMode>("standard");
  const [grantsNextPlacementRatingProtection, setGrantsNextPlacementRatingProtection] = useState(false);
  const [error, setError] = useState("");

  const [editTournamentId, setEditTournamentId] = useState("");
  const [editName, setEditName] = useState("");
  const [editHeldOn, setEditHeldOn] = useState("");
  const [editParticipantIds, setEditParticipantIds] = useState<string[]>([]);
  const [editGroupAssignments, setEditGroupAssignments] = useState(() => {
    return createEmptyGroupAssignments(0, 1);
  });
  const [editTournamentFormat, setEditTournamentFormat] = useState<TournamentFormat>("league-and-tournament");
  const [editTournamentSeedPlayerIds, setEditTournamentSeedPlayerIds] = useState<string[]>([]);
  const [editLeagueCount, setEditLeagueCount] = useState<PreliminaryLeagueCount>(1);
  const [editMatchCount, setEditMatchCount] = useState(0);
  const [editMatchCountsByLeagueSize, setEditMatchCountsByLeagueSize] = useState<PreliminaryMatchCountsByLeagueSize>({});
  const [editFinalsMode, setEditFinalsMode] = useState<FinalsAdvanceMode>("standard");
  const [editGrantsNextPlacementRatingProtection, setEditGrantsNextPlacementRatingProtection] = useState(false);
  const [editPlacements, setEditPlacements] = useState<string[]>(["", "", "", ""]);

  const activePlayers = useMemo(() => {
    return players.filter((player) => player["is-active"]);
  }, [players]);
  const hasPreliminary = tournamentFormat !== "tournament-only";
  const hasFinalTournament = tournamentFormat !== "league-only";
  const editHasPreliminary = editTournamentFormat !== "tournament-only";
  const editHasFinalTournament = editTournamentFormat !== "league-only";

  const availableLeagueCounts = useMemo(() => {
    if (!hasPreliminary) {
      return [];
    }
    if (tournamentFormat === "league-only") {
      return [1] as PreliminaryLeagueCount[];
    }
    return availablePreliminaryLeagueCounts(participantCount);
  }, [hasPreliminary, participantCount, tournamentFormat]);
  const editAvailableLeagueCounts = useMemo(() => {
    if (!editHasPreliminary) {
      return [];
    }
    if (editTournamentFormat === "league-only") {
      return [1] as PreliminaryLeagueCount[];
    }
    return availablePreliminaryLeagueCounts(editParticipantIds.length);
  }, [editHasPreliminary, editParticipantIds.length, editTournamentFormat]);
  const leagueSizes = useMemo(() => {
    return hasPreliminary ? uniqueLeagueSizes(participantCount, leagueCount) : [];
  }, [hasPreliminary, participantCount, leagueCount]);
  const editLeagueSizes = useMemo(() => {
    return editHasPreliminary ? uniqueLeagueSizes(editParticipantIds.length, editLeagueCount) : [];
  }, [editHasPreliminary, editParticipantIds.length, editLeagueCount]);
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
  const editAssignedPlayerIds = useMemo(() => {
    return PRELIMINARY_GROUPS.flatMap((groupName) => {
      return editGroupAssignments[groupName] ?? [];
    }).filter((playerId) => !!playerId);
  }, [editGroupAssignments]);

  const editBundle = tournaments.find((bundle) => {
    return bundle.tournament["tournament-id"] === editTournamentId;
  }) ?? null;

  function applyEditBundle(target: TournamentBundle) {
    setEditTournamentId(target.tournament["tournament-id"]);
    setEditName(target.tournament["tournament-name"]);
    setEditHeldOn(target.tournament["held-on"]);
    setEditParticipantIds([...target.tournament["participant-ids"]]);
    setEditTournamentFormat(target.tournament["tournament-format"] ?? "league-and-tournament");
    setEditTournamentSeedPlayerIds([...(target.tournament["tournament-seed-player-ids"] ?? [])]);
    setEditGroupAssignments(Object.fromEntries(
      PRELIMINARY_GROUPS.map((groupName) => [
        groupName,
        [...(target.tournament["preliminary-groups"][groupName] ?? [])],
      ]),
    ));
    setEditLeagueCount(target.tournament["preliminary-league-count"]);
    setEditMatchCount(target.tournament["preliminary-match-count"]);
    setEditMatchCountsByLeagueSize(
      target.tournament["preliminary-match-counts-by-league-size"]
        ?? legacyMatchCountsByLeagueSize(
          target.tournament["participant-ids"].length,
          target.tournament["preliminary-league-count"],
          target.tournament["preliminary-match-count"],
        ),
    );
    setEditFinalsMode(target.tournament["finals-advance-mode"]);
    setEditGrantsNextPlacementRatingProtection(
      !!target.tournament["grants-next-placement-rating-protection"],
    );
    setEditPlacements(Array.from({ length: 4 }, (_, index) => {
      return target.tournament["placement-player-ids"][index] ?? "";
    }));
  }

  useEffect(() => {
    if (!tournaments.length) {
      setEditTournamentId("");
      return;
    }
    const target = tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === editTournamentId;
    }) ?? tournaments.at(0);
    if (target) {
      applyEditBundle(target);
    }
  }, [tournaments, editTournamentId]);

  function selectEditTournament(tournamentId: string) {
    const target = tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === tournamentId;
    });
    if (target) {
      applyEditBundle(target);
    }
  }

  function updateCreateFormat(
    nextParticipantCount: number,
    requestedLeagueCount = leagueCount,
    requestedFormat = tournamentFormat,
  ) {
    // 入力中は印刷用総当たり表を再生成せず、設定変更時に古いプレビューだけ破棄します。
    setBlankLeagueTemplates([]);
    if (requestedFormat === "tournament-only") {
      setLeagueCount(1);
      setMatchCount(0);
      setMatchCountsByLeagueSize({});
      setFinalsMode("standard");
      setGroupAssignments({});
      return;
    }

    const selectedLeagueCount = requestedFormat === "league-only"
      ? 1
      : nextLeagueCount(nextParticipantCount, requestedLeagueCount);
    setLeagueCount(selectedLeagueCount);
    const nextMatchCounts = defaultMatchCountsByLeagueSize(
      nextParticipantCount,
      selectedLeagueCount,
    );
    setMatchCountsByLeagueSize(nextMatchCounts);
    setMatchCount(Object.values(nextMatchCounts).at(0) ?? 0);
    setFinalsMode((current) => normalizedFinalsMode(selectedLeagueCount, current));
    setGroupAssignments(createEmptyGroupAssignments(nextParticipantCount, selectedLeagueCount));
  }

  function changeTournamentFormat(nextFormat: TournamentFormat) {
    setTournamentFormat(nextFormat);
    updateCreateFormat(participantCount, leagueCount, nextFormat);
    setError("");
  }

  function changeParticipantCount(nextParticipantCount: number) {
    const normalizedCount = Number.isInteger(nextParticipantCount) && nextParticipantCount >= 0
      ? nextParticipantCount
      : 0;
    setParticipantCount(normalizedCount);
    setParticipantIds([]);
    updateCreateFormat(normalizedCount);
    setError("");
  }

  function updateEditFormat(
    nextParticipantIds: string[],
    requestedLeagueCount = editLeagueCount,
    requestedFormat = editTournamentFormat,
  ) {
    if (requestedFormat === "tournament-only") {
      setEditLeagueCount(1);
      setEditMatchCount(0);
      setEditMatchCountsByLeagueSize({});
      setEditFinalsMode("standard");
      setEditGroupAssignments({});
      return;
    }

    const selectedLeagueCount = requestedFormat === "league-only"
      ? 1
      : nextLeagueCount(nextParticipantIds.length, requestedLeagueCount);
    setEditLeagueCount(selectedLeagueCount);
    const nextMatchCounts = defaultMatchCountsByLeagueSize(
      nextParticipantIds.length,
      selectedLeagueCount,
    );
    setEditMatchCountsByLeagueSize(nextMatchCounts);
    setEditMatchCount(Object.values(nextMatchCounts).at(0) ?? 0);
    setEditFinalsMode((current) => normalizedFinalsMode(selectedLeagueCount, current));
    setEditGroupAssignments(createEmptyGroupAssignments(
      nextParticipantIds.length,
      selectedLeagueCount,
    ));
  }

  function changeEditTournamentFormat(nextFormat: TournamentFormat) {
    setEditTournamentFormat(nextFormat);
    setEditTournamentSeedPlayerIds([]);
    updateEditFormat(editParticipantIds, editLeagueCount, nextFormat);
    setError("");
  }

  function toggleParticipant(playerId: string) {
    const isSelected = participantIds.includes(playerId);
    if (!isSelected && participantIds.length >= participantCount) {
      setError(`参加者は予定人数の${participantCount}名まで選択できます。`);
      return;
    }
    const nextParticipantIds = isSelected
      ? participantIds.filter((candidateId) => candidateId !== playerId)
      : [...participantIds, playerId];
    setParticipantIds(nextParticipantIds);
    setGroupAssignments(hasPreliminary
      ? createEmptyGroupAssignments(participantCount, leagueCount)
      : {});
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
    if (participantIds.length !== participantCount) {
      setError(`参加者を${participantCount}名選択してから抽選してください。`);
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

  function toggleEditParticipant(playerId: string) {
    const nextParticipantIds = editParticipantIds.includes(playerId)
      ? editParticipantIds.filter((candidateId) => candidateId !== playerId)
      : [...editParticipantIds, playerId];
    const selectedLeagueCount = editTournamentFormat === "league-only"
      ? 1
      : nextLeagueCount(nextParticipantIds.length, editLeagueCount);
    setEditParticipantIds(nextParticipantIds);
    setEditTournamentSeedPlayerIds([]);
    updateEditFormat(nextParticipantIds, selectedLeagueCount);
  }

  function changeLeagueCount(nextLeagueCount: PreliminaryLeagueCount) {
    setLeagueCount(nextLeagueCount);
    const nextMatchCounts = defaultMatchCountsByLeagueSize(participantCount, nextLeagueCount);
    setMatchCountsByLeagueSize(nextMatchCounts);
    setMatchCount(Object.values(nextMatchCounts).at(0) ?? 0);
    setFinalsMode((current) => normalizedFinalsMode(nextLeagueCount, current));
    setGroupAssignments(createEmptyGroupAssignments(participantCount, nextLeagueCount));
    setBlankLeagueTemplates([]);
  }

  function changeEditLeagueCount(nextLeagueCount: PreliminaryLeagueCount) {
    setEditLeagueCount(nextLeagueCount);
    const nextMatchCounts = defaultMatchCountsByLeagueSize(
      editParticipantIds.length,
      nextLeagueCount,
    );
    setEditMatchCountsByLeagueSize(nextMatchCounts);
    setEditMatchCount(Object.values(nextMatchCounts).at(0) ?? 0);
    setEditFinalsMode((current) => normalizedFinalsMode(nextLeagueCount, current));
    setEditGroupAssignments(createEmptyGroupAssignments(editParticipantIds.length, nextLeagueCount));
  }

  function assignEditPlayerToGroupSlot(
    groupName: (typeof PRELIMINARY_GROUPS)[number],
    slotIndex: number,
    playerId: string,
  ) {
    setEditGroupAssignments((current) => ({
      ...current,
      [groupName]: (current[groupName] ?? []).map((currentPlayerId, currentIndex) => {
        return currentIndex === slotIndex ? playerId : currentPlayerId;
      }),
    }));
  }

  /** 修正画面でも同じ境界抽選を使い、必要なら手動で各枠を微調整できます。 */
  function drawEditGroupAssignments() {
    if (!editParticipantIds.length) {
      return;
    }
    if (!editBundle) {
      return;
    }
    const assignmentRatingStates = preliminaryAssignmentRatingStates(
      editParticipantIds,
      ratingStates,
      tournaments.map((bundle) => bundle.tournament),
      {
        "tournament-id": editTournamentId,
        "held-on": editHeldOn,
        "created-at": editBundle.tournament["created-at"],
      },
    );
    setEditGroupAssignments(assignPreliminaryGroups(
      editParticipantIds,
      assignmentRatingStates,
      `edit-draw:${editTournamentId}:${crypto.randomUUID()}`,
      editLeagueCount,
    ));
    setError("");
  }

  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editBundle) {
      return;
    }
    setError("");

    const placementPlayerIds = editPlacements.filter((playerId) => !!playerId);
    const hasDuplicatePlacement = new Set(placementPlayerIds).size !== placementPlayerIds.length;
    if (hasDuplicatePlacement) {
      setError("ベスト4に同じ選手を複数指定できません。");
      return;
    }
    const hasOutsidePlacement = placementPlayerIds.some((playerId) => {
      return !editParticipantIds.includes(playerId);
    });
    if (hasOutsidePlacement) {
      setError("ベスト4は大会参加者から選択してください。");
      return;
    }

    const uniqueEditAssignedPlayerIds = new Set(editAssignedPlayerIds);
    const hasIncompleteEditAssignments = editHasPreliminary && (
      editAssignedPlayerIds.length !== editParticipantIds.length
      || uniqueEditAssignedPlayerIds.size !== editParticipantIds.length
      || editParticipantIds.some((playerId) => !uniqueEditAssignedPlayerIds.has(playerId))
    );
    if (hasIncompleteEditAssignments) {
      setError("参加者をA/B/C…の全ての枠へ1人ずつ配置してください。");
      return;
    }

    const oldParticipantKey = [...editBundle.tournament["participant-ids"]].sort().join(":");
    const nextParticipantKey = [...editParticipantIds].sort().join(":");
    const participantsChanged = oldParticipantKey !== nextParticipantKey;
    const currentTournamentFormat = editBundle.tournament["tournament-format"] ?? "league-and-tournament";
    const formatChanged = currentTournamentFormat !== editTournamentFormat;
    const dateChanged = editBundle.tournament["held-on"] !== editHeldOn;

    const nextFinalsMode = editHasFinalTournament
      ? normalizedFinalsMode(editLeagueCount, editFinalsMode)
      : "standard";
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
          tournaments.map((bundle) => bundle.tournament),
          {
            "tournament-id": editTournamentId,
            "held-on": editHeldOn,
            "created-at": editBundle.tournament["created-at"],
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
      ...editBundle.tournament,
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
      "placement-player-ids": placementPlayerIds,
    };

    try {
      validateTournament(nextTournament);
      const leagueCountChanged = editBundle.tournament["preliminary-league-count"] !== editLeagueCount;
      const matchCountChanged = editBundle.tournament["preliminary-match-count"]
        !== nextTournament["preliminary-match-count"]
        || JSON.stringify(editBundle.tournament["preliminary-match-counts-by-league-size"] ?? {})
          !== JSON.stringify(nextTournament["preliminary-match-counts-by-league-size"] ?? {});
      const finalsModeChanged = editBundle.tournament["finals-advance-mode"] !== nextFinalsMode;
      const groupAssignmentsChanged = PRELIMINARY_GROUPS.some((groupName) => {
        return (editBundle.tournament["preliminary-groups"][groupName] ?? []).join(":")
          !== (nextTournament["preliminary-groups"][groupName] ?? []).join(":");
      });
      const seedChanged = (editBundle.tournament["tournament-seed-player-ids"] ?? []).join(":")
        !== nextTournamentSeedPlayerIds.join(":");
      const structureChanged = formatChanged
        || participantsChanged
        || leagueCountChanged
        || matchCountChanged
        || finalsModeChanged
        || groupAssignmentsChanged
        || seedChanged;
      if (structureChanged) {
        const shouldReset = window.confirm(
          "大会形式を変更すると対戦構造・入力済み結果・順位確定を再生成します。確定済み大会は一度未確定へ戻り、公開対象から外してレートを再計算します。続けますか？",
        );
        if (!shouldReset) {
          return;
        }
      }
      await onUpdate({
        "tournament-id": editBundle.tournament["tournament-id"],
        "tournament-name": editName.trim(),
        "held-on": editHeldOn,
        "participant-ids": editParticipantIds,
        "tournament-format": editTournamentFormat,
        "tournament-seed-player-ids": nextTournamentSeedPlayerIds,
        "preliminary-league-count": editLeagueCount,
        "preliminary-match-count": nextTournament["preliminary-match-count"],
        "preliminary-match-counts-by-league-size": nextTournament["preliminary-match-counts-by-league-size"] ?? {},
        "grants-next-placement-rating-protection": editGrantsNextPlacementRatingProtection,
        "preliminary-groups": nextTournament["preliminary-groups"],
        "finals-advance-mode": nextFinalsMode,
        "placement-player-ids": placementPlayerIds,
      });
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "大会情報を更新できませんでした。");
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const timestamp = currentTimestamp();
    const tournamentId = createTournamentId(heldOn);
    const nextFinalsMode = normalizedFinalsMode(leagueCount, finalsMode);
    const hasWrongParticipantCount = participantIds.length !== participantCount;
    if (hasWrongParticipantCount) {
      setError(`参加者を${participantCount}名選択してください。`);
      return;
    }
    const uniqueAssignedPlayerIds = new Set(assignedPlayerIds);
    const hasIncompleteAssignments = hasPreliminary && (
      assignedPlayerIds.length !== participantCount
      || uniqueAssignedPlayerIds.size !== participantCount
      || participantIds.some((playerId) => !uniqueAssignedPlayerIds.has(playerId))
    );
    if (hasIncompleteAssignments) {
      setError("選択した参加者をA/B/C…の全ての枠へ1人ずつ配置してください。");
      return;
    }

    const assignmentRatingStates = preliminaryAssignmentRatingStates(
      participantIds,
      ratingStates,
      tournaments.map((bundle) => bundle.tournament),
      {
        "tournament-id": tournamentId,
        "held-on": heldOn,
        "created-at": timestamp,
      },
    );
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
      "preliminary-groups": hasPreliminary ? groupAssignments : {},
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

    try {
      validateTournament(tournament);
      const schedule = hasPreliminary ? buildPreliminarySchedule(tournament) : [];
      const matches: MatchRecord[] = schedule.map((scheduledMatch) => ({
        "match-id": `match-${crypto.randomUUID()}`,
        "player-1-management-id": scheduledMatch["player-1-management-id"],
        "player-2-management-id": scheduledMatch["player-2-management-id"],
        "player-1-score": null,
        "player-2-score": null,
        "round-name": PRELIMINARY_ROUND,
        "group-name": scheduledMatch["group-name"],
        "is-forfeit": false,
        "match-order": scheduledMatch["match-order"],
        status: "pending",
        "created-at": timestamp,
        "updated-at": timestamp,
      }));
      await onCreate({ tournament, matches });
      setName("");
      setParticipantCount(0);
      setParticipantIds([]);
      setGroupAssignments(createEmptyGroupAssignments(0, 1));
      setTournamentFormat("league-and-tournament");
      setLeagueCount(1);
      setMatchCount(0);
      setMatchCountsByLeagueSize({});
      setBlankLeagueTemplates([]);
      setFinalsMode("standard");
      setGrantsNextPlacementRatingProtection(false);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "作成できませんでした。");
    }
  }

  return (
    <section className="workspace-section" aria-labelledby="tournaments-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">TOURNAMENTS</p>
          <h2 id="tournaments-title">大会</h2>
        </div>
      </header>

      <div className="split-layout">
        <div className="list-panel">
          {!tournaments.length ? (
            <p className="empty-message">大会はまだありません。</p>
          ) : (
            tournaments.map((bundle) => (
              <article className="tournament-record" key={bundle.tournament["tournament-id"]}>
                <button
                  className="record-button"
                  type="button"
                  onClick={() => onOpen(bundle.tournament["tournament-id"])}
                >
                  <span>{bundle.tournament["held-on"]}</span>
                  <strong>{bundle.tournament["tournament-name"]}</strong>
                  <small>
                    {bundle.tournament["participant-ids"].length}名 / {tournamentStructureLabel(bundle.tournament)} / {
                      bundle.tournament["finalized-at"] ? "確定" : "入力中"
                    }
                  </small>
                </button>
                <button
                  className="secondary-link"
                  type="button"
                  onClick={() => selectEditTournament(bundle.tournament["tournament-id"])}
                >
                  修正
                </button>
                <button
                  className="danger-link"
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    const shouldDelete = window.confirm(
                      `${bundle.tournament["tournament-name"]}を削除しますか？`,
                    );
                    if (shouldDelete) {
                      void onDelete(bundle);
                    }
                  }}
                >
                  削除
                </button>
              </article>
            ))
          )}
        </div>

        <form className="editor-card" onSubmit={handleCreate}>
          <h3>新しい大会</h3>
          <div className="form-grid">
            <label>
              <span>大会名</span>
              <input value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label>
              <span>開催日</span>
              <input type="date" value={heldOn} onChange={(event) => setHeldOn(event.target.value)} />
            </label>
            <label>
              <span>参加予定人数</span>
              <input
                type="number"
                min={2}
                value={participantCount || ""}
                onChange={(event) => changeParticipantCount(Number(event.target.value))}
                placeholder="例：18"
              />
            </label>
            <label>
              <span>大会形式</span>
              <select
                value={tournamentFormat}
                onChange={(event) => changeTournamentFormat(event.target.value as TournamentFormat)}
              >
                {Object.entries(TOURNAMENT_FORMAT_LABELS).map(([value, label]) => (
                  <option value={value} key={value}>{label}</option>
                ))}
              </select>
            </label>
            {hasPreliminary && (
              <label>
                <span>予選リーグ数</span>
                <select
                  value={leagueCount}
                  disabled={tournamentFormat === "league-only"}
                  onChange={(event) => changeLeagueCount(Number(event.target.value) as PreliminaryLeagueCount)}
                >
                  {LEAGUE_COUNT_OPTIONS.map((value) => (
                    <option
                      value={value}
                      key={value}
                      disabled={!availableLeagueCounts.includes(value)}
                    >
                      {value}リーグ
                    </option>
                  ))}
                </select>
              </label>
            )}
            {hasPreliminary && leagueSizes.map((leagueSize) => {
              const options = availablePreliminaryMatchCountsForLeagueSize(leagueSize);
              const sizeKey = preliminaryLeagueSizeKey(leagueSize);
              const selectedCount = matchCountForSize(matchCountsByLeagueSize, leagueSize, matchCount);
              return (
                <label key={sizeKey}>
                  <span>{leagueSize}人リーグ：1人あたり予選試合数</span>
                  <select
                    value={selectedCount}
                    disabled={!options.length}
                    onChange={(event) => {
                      const nextCount = Number(event.target.value);
                      setMatchCountsByLeagueSize((current) => ({ ...current, [sizeKey]: nextCount }));
                      setMatchCount(nextCount);
                      setBlankLeagueTemplates([]);
                    }}
                  >
                    {!options.length && <option value={0}>選択不可</option>}
                    {options.map((value) => (
                      <option value={value} key={value}>{value}試合</option>
                    ))}
                  </select>
                </label>
              );
            })}
            {hasPreliminary && hasFinalTournament && (
              <label>
                <span>決勝進出方式</span>
                <select
                  value={normalizedFinalsMode(leagueCount, finalsMode)}
                  disabled={leagueCount === 1}
                  onChange={(event) => {
                    setFinalsMode(event.target.value as FinalsAdvanceMode);
                    setBlankLeagueTemplates([]);
                  }}
                >
                  <option value="standard">通常</option>
                  <option value="balanced">均等人数勝ち上がり</option>
                </select>
              </label>
            )}
          </div>
          <label className="tournament-setting-option">
            <input
              type="checkbox"
              checked={grantsNextPlacementRatingProtection}
              onChange={(event) => setGrantsNextPlacementRatingProtection(event.target.checked)}
            />
            <span>次回組み分けレート保護</span>
          </label>
          <p className="field-note">
            ONの場合、この大会で開催前よりレートが下がった参加者は、次に参加する大会の自動組み分けで1回だけ開催前レートを使います。実レート・総当たり表・印刷物には表示しません。
          </p>
          {hasPreliminary ? (
            <p className="field-note">
              {formatCapacityPreview(participantCount, leagueCount)}。試合数はリーグ人数ごとに、全員同数にできる値から選べます。
              {tournamentFormat === "league-only" ? " 総当たり順位をそのまま最終順位にします。" : ""}
            </p>
          ) : (
            <p className="field-note">
              参加者を組み分け用レートの高い順にシードし、1位と2位は決勝まで、1〜4位は準決勝まで当たらない配置にします。最大32名です。
            </p>
          )}

          <fieldset className="participant-fieldset">
            <legend>参加者（{participantIds.length} / {participantCount || 0}名）</legend>
            <div className="participant-grid">
              {activePlayers.map((player) => (
                <label className="participant-option" key={player["management-id"]}>
                  <input
                    type="checkbox"
                    checked={participantIds.includes(player["management-id"])}
                    disabled={!participantIds.includes(player["management-id"]) && participantIds.length >= participantCount}
                    onChange={() => toggleParticipant(player["management-id"])}
                  />
                  <span>{player["management-id"]}｜{player["player-name"]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {hasPreliminary && participantCount > 0 && participantIds.length === participantCount && (
            <fieldset className="group-assignment-fieldset">
              <legend>グループ配置</legend>
              <div className="group-assignment-heading">
                <p className="field-note">
                  現在レートを基準に、保護対象者だけ次回組み分け用レートを適用し、同レートとリーグ境界だけを抽選してA/B/C…へ配置します。抽選後も各枠は手動変更できます。
                </p>
                <button
                  className="secondary-action"
                  type="button"
                  onClick={drawGroupAssignments}
                >
                  抽選して配置
                </button>
              </div>
              <div className="group-assignment-grid">
                {PRELIMINARY_GROUPS.map((groupName) => {
                  const slots = groupAssignments[groupName] ?? [];
                  if (!slots.length) {
                    return null;
                  }
                  return (
                    <div className="group-assignment-card" key={groupName}>
                      <h4>{preliminaryLeagueDisplayName(leagueCount, groupName)}</h4>
                      {slots.map((assignedPlayerId, slotIndex) => (
                        <label key={`${groupName}-${slotIndex + 1}`}>
                          <span>{participantSlotLabel(slotIndex)}</span>
                          <select
                            value={assignedPlayerId}
                            onChange={(event) => assignPlayerToGroupSlot(
                              groupName,
                              slotIndex,
                              event.target.value,
                            )}
                          >
                            <option value="">未配置</option>
                            {participantIds.map((playerId) => {
                              const isUsedElsewhere = assignedPlayerIds.includes(playerId)
                                && assignedPlayerId !== playerId;
                              const player = players.find((candidate) => {
                                return candidate["management-id"] === playerId;
                              });
                              return (
                                <option
                                  value={playerId}
                                  disabled={isUsedElsewhere}
                                  key={playerId}
                                >
                                  {player?.["player-name"] ?? playerId}
                                </option>
                              );
                            })}
                          </select>
                        </label>
                      ))}
                    </div>
                  );
                })}
              </div>
            </fieldset>
          )}

          {!!error && <p className="form-error" role="alert">{error}</p>}
          <button
            className="primary-action"
            type="submit"
            disabled={
              isBusy
              || participantCount < 2
              || participantIds.length !== participantCount
              || (hasPreliminary && !hasValidMatchCounts)
              || (hasPreliminary && assignedPlayerIds.length !== participantCount)
            }
          >
            {isBusy ? "作成中…" : hasPreliminary ? "配置を確定して大会を作成" : "シードを確定して大会を作成"}
          </button>
        </form>
      </div>

      {hasPreliminary && participantCount > 0 && (
        <section className="blank-league-template">
          <div className="blank-league-template__heading no-print">
            <div>
              <p className="section-kicker">BLANK SHEETS</p>
              <h3>空欄の総当たり表</h3>
              <p className="field-note">
                人数・リーグ数・試合数を決めたあと「総当たり表を作成」を押すと反映します。入力途中には自動生成しません。
              </p>
            </div>
            <div className="blank-league-template__actions">
              <button
                className="secondary-action"
                type="button"
                disabled={!hasValidMatchCounts}
                onClick={createBlankLeagueSheets}
              >
                総当たり表を作成
              </button>
              {!!blankLeagueTemplates.length && (
                <button className="primary-action" type="button" onClick={printBlankLeagueSheets}>
                  A4横で空欄表を印刷
                </button>
              )}
            </div>
          </div>
          {!!blankLeagueTemplates.length && (
            <div className="league-sheets blank-league-template__sheets">
              {blankLeagueTemplates.map((template) => (
                <LeagueSheet
                  groupName={template.groupName}
                  playerIds={template.playerIds}
                  matches={template.matches}
                  key={template.groupName}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {!!editBundle && (
        <form className="editor-card tournament-edit-card" onSubmit={handleUpdate}>
          <div className="section-heading">
            <div>
              <p className="section-kicker">EDIT TOURNAMENT</p>
              <h3>大会情報を修正</h3>
            </div>
            <select value={editTournamentId} onChange={(event) => selectEditTournament(event.target.value)}>
              {tournaments.map((bundle) => (
                <option key={bundle.tournament["tournament-id"]} value={bundle.tournament["tournament-id"]}>
                  {bundle.tournament["held-on"]}｜{bundle.tournament["tournament-name"]}
                </option>
              ))}
            </select>
          </div>
          <div className="form-grid">
            <label><span>大会名</span><input value={editName} onChange={(event) => setEditName(event.target.value)} /></label>
            <label><span>開催日</span><input type="date" value={editHeldOn} onChange={(event) => setEditHeldOn(event.target.value)} /></label>
            <label>
              <span>大会形式</span>
              <select
                value={editTournamentFormat}
                onChange={(event) => changeEditTournamentFormat(event.target.value as TournamentFormat)}
              >
                {Object.entries(TOURNAMENT_FORMAT_LABELS).map(([value, label]) => (
                  <option value={value} key={value}>{label}</option>
                ))}
              </select>
            </label>
            {editHasPreliminary && (
              <label>
                <span>予選リーグ数</span>
                <select
                  value={editLeagueCount}
                  disabled={editTournamentFormat === "league-only"}
                  onChange={(event) => changeEditLeagueCount(Number(event.target.value) as PreliminaryLeagueCount)}
                >
                  {LEAGUE_COUNT_OPTIONS.map((value) => (
                    <option
                      value={value}
                      key={value}
                      disabled={!editAvailableLeagueCounts.includes(value)}
                    >
                      {value}リーグ
                    </option>
                  ))}
                </select>
              </label>
            )}
            {editHasPreliminary && editLeagueSizes.map((leagueSize) => {
              const options = availablePreliminaryMatchCountsForLeagueSize(leagueSize);
              const sizeKey = preliminaryLeagueSizeKey(leagueSize);
              const selectedCount = matchCountForSize(editMatchCountsByLeagueSize, leagueSize, editMatchCount);
              return (
                <label key={sizeKey}>
                  <span>{leagueSize}人リーグ：1人あたり予選試合数</span>
                  <select
                    value={selectedCount}
                    disabled={!options.length}
                    onChange={(event) => {
                      const nextCount = Number(event.target.value);
                      setEditMatchCountsByLeagueSize((current) => ({ ...current, [sizeKey]: nextCount }));
                      setEditMatchCount(nextCount);
                    }}
                  >
                    {!options.length && <option value={0}>選択不可</option>}
                    {options.map((value) => (
                      <option value={value} key={value}>{value}試合</option>
                    ))}
                  </select>
                </label>
              );
            })}
            {editHasPreliminary && editHasFinalTournament && (
              <label>
                <span>決勝進出方式</span>
                <select
                  value={normalizedFinalsMode(editLeagueCount, editFinalsMode)}
                  disabled={editLeagueCount === 1}
                  onChange={(event) => setEditFinalsMode(event.target.value as FinalsAdvanceMode)}
                >
                  <option value="standard">通常</option>
                  <option value="balanced">均等人数勝ち上がり</option>
                </select>
              </label>
            )}
          </div>
          <label className="tournament-setting-option">
            <input
              type="checkbox"
              checked={editGrantsNextPlacementRatingProtection}
              onChange={(event) => setEditGrantsNextPlacementRatingProtection(event.target.checked)}
            />
            <span>次回組み分けレート保護</span>
          </label>
          <p className="field-note">
            ONの場合、この大会で開催前よりレートが下がった参加者は、次に参加する大会の自動組み分けで1回だけ開催前レートを使います。実レート・総当たり表・印刷物には表示しません。
          </p>
          {editHasPreliminary ? (
            <p className="field-note">
              {formatCapacityPreview(editParticipantIds.length, editLeagueCount)}。大会形式を変えると対戦構造を再生成します。
              {editTournamentFormat === "league-only" ? " 総当たり順位をそのまま最終順位にします。" : ""}
            </p>
          ) : (
            <p className="field-note">
              レート順のシード配置です。参加者または開催日を変更した場合は、保存時に組み分け用レートからシードを再計算します。
            </p>
          )}
          <fieldset className="participant-fieldset">
            <legend>参加者（{editParticipantIds.length}名）</legend>
            <div className="participant-grid">
              {players.map((player) => (
                <label className="participant-option" key={player["management-id"]}>
                  <input
                    type="checkbox"
                    checked={editParticipantIds.includes(player["management-id"])}
                    onChange={() => toggleEditParticipant(player["management-id"])}
                  />
                  <span>{player["management-id"]}｜{player["player-name"]}{player["is-active"] ? "" : "（無効）"}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {editHasPreliminary && (
          <fieldset className="group-assignment-fieldset">
            <legend>グループ配置</legend>
            <div className="group-assignment-heading">
              <p className="field-note">
                大会作成時と同じ組み分けレート・境界抽選でA/B/C…へ再配置できます。配置を変えると対戦構造を再生成します。
              </p>
              <button
                className="secondary-action"
                type="button"
                onClick={drawEditGroupAssignments}
              >
                抽選して再配置
              </button>
            </div>
            <div className="group-assignment-grid">
              {PRELIMINARY_GROUPS.map((groupName) => {
                const slots = editGroupAssignments[groupName] ?? [];
                if (!slots.length) {
                  return null;
                }
                return (
                  <div className="group-assignment-card" key={groupName}>
                    <h4>{preliminaryLeagueDisplayName(editLeagueCount, groupName)}</h4>
                    {slots.map((assignedPlayerId, slotIndex) => (
                      <label key={`edit-${groupName}-${slotIndex + 1}`}>
                        <span>{participantSlotLabel(slotIndex)}</span>
                        <select
                          value={assignedPlayerId}
                          onChange={(event) => assignEditPlayerToGroupSlot(
                            groupName,
                            slotIndex,
                            event.target.value,
                          )}
                        >
                          <option value="">未配置</option>
                          {editParticipantIds.map((playerId) => {
                            const isUsedElsewhere = editAssignedPlayerIds.includes(playerId)
                              && assignedPlayerId !== playerId;
                            const player = players.find((candidate) => {
                              return candidate["management-id"] === playerId;
                            });
                            return (
                              <option
                                value={playerId}
                                disabled={isUsedElsewhere}
                                key={playerId}
                              >
                                {player?.["player-name"] ?? playerId}
                              </option>
                            );
                          })}
                        </select>
                      </label>
                    ))}
                  </div>
                );
              })}
            </div>
          </fieldset>
          )}
          {!editHasPreliminary && (
            <fieldset className="participant-fieldset">
              <legend>トーナメントシード</legend>
              {!!editTournamentSeedPlayerIds.length ? (
                <ol>
                  {editTournamentSeedPlayerIds.map((playerId, index) => (
                    <li key={playerId}>
                      {index + 1}位シード｜{players.find((player) => player["management-id"] === playerId)?.["player-name"] ?? playerId}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="field-note">保存時にレート順でシードを作成します。</p>
              )}
            </fieldset>
          )}
          <fieldset className="placement-fieldset">
            <legend>ベスト4（必要な場合だけ修正）</legend>
            <div className="form-grid form-grid--four">
              {["1位", "2位", "3位", "4位"].map((label, index) => (
                <label key={label}>
                  <span>{label}</span>
                  <select
                    value={editPlacements[index] ?? ""}
                    onChange={(event) => setEditPlacements((current) => current.map((value, currentIndex) => {
                      return currentIndex === index ? event.target.value : value;
                    }))}
                  >
                    <option value="">未設定</option>
                    {editParticipantIds.map((playerId) => (
                      <option value={playerId} key={playerId}>
                        {players.find((player) => player["management-id"] === playerId)?.["player-name"] ?? playerId}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="field-note">
            大会形式・参加者・組み分け・試合数など対戦構造に関わる設定を変更すると、大会を未確定へ戻して対戦を再生成します。
          </p>
          {!!error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-action" type="submit" disabled={isBusy}>大会情報を保存</button>
        </form>
      )}
    </section>
  );
}
