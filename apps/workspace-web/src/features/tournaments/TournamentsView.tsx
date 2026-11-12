import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { MAX_TOURNAMENT_ONLY_PARTICIPANTS, PRELIMINARY_GROUPS, PRELIMINARY_ROUND } from "@shared/constants";
import { currentTimestamp } from "@shared/date";
import type {
  FinalsAdvanceMode,
  FinalsAdvanceCounts,
  MatchRecord,
  PreliminaryLeagueCount,
  PreliminaryMatchCountsByLeagueSize,
  PlayerRecord,
  RatingState,
  TournamentFormat,
  TournamentRecord,
} from "@shared/types";
import {
  MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS,
  assignPreliminaryGroups,
  leagueCapacitiesFor,
  automaticTournamentPlan,
  availablePreliminaryLeagueCounts,
  availablePreliminaryMatchCountsForLeagueSize,
  buildPreliminarySchedule,
  preliminaryLeagueSizeKey,
  preliminaryAssignmentRatingStates,
  seedTournamentPlayers,
  validateTournament,
} from "@core/index";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { LeagueSheet } from "@workspace/features/export/LeagueSheet";
import { GroupAssignmentEditor } from "./GroupAssignmentEditor";
import { TournamentTransferGuide } from "./TournamentTransferGuide";
import { TournamentList } from "./TournamentList";
import {
  buildBlankLeagueTemplates,
  createEmptyGroupAssignments,
} from "./blankTournamentTemplate";
import {
  participantSlotLabel,
  preliminaryLeagueDisplayName,
} from "./preliminaryDisplay";
import type { TournamentManagersUpdateInput, TournamentUpdateInput } from "./types";
import { listAdminUsers, type AdminUserSummary } from "@workspace/lib/firebase/adminUsers";
import { defaultFinalsAdvanceCounts } from "@core/finalsSettings";
import {
  LEAGUE_COUNT_OPTIONS,
  TOURNAMENT_FORMAT_LABELS,
  createTournamentId,
  configuredFinalsAdvanceCounts,
  defaultMatchCountsByLeagueSize,
  formatCapacityPreview,
  legacyMatchCountsByLeagueSize,
  matchCountForSize,
  nextLeagueCount,
  normalizedFinalsMode,
  tournamentMatchCountSummary,
  tournamentStructureLabel,
  uniqueLeagueSizes,
} from "./tournamentFormModel";

interface TournamentsViewProps {
  players: PlayerRecord[];
  ratingStates: Record<string, RatingState>;
  tournaments: TournamentBundle[];
  isBusy: boolean;
  canEditTournament?: (tournament: TournamentRecord) => boolean;
  /** 管理者割り当て画面はスーパー管理者だけに表示します。 */
  isSuperAdmin?: boolean;
  onUpdateManagers?: (input: TournamentManagersUpdateInput) => Promise<void>;
  onCreate: (bundle: TournamentBundle) => Promise<void>;
  onOpen: (tournamentId: string) => void;
  onDelete: (bundle: TournamentBundle) => Promise<void>;
  onUpdate: (input: TournamentUpdateInput) => Promise<TournamentBundle | void>;
  publicationEnabled?: boolean;
  onSaveManaged?: (bundle: TournamentBundle) => Promise<void>;
  onPublishManaged?: (bundle: TournamentBundle) => Promise<void>;
  managedConflictIds?: string[];
  onRestoreManaged?: (tournamentId: string) => Promise<void>;
}

/** 大会作成、参加者選択、リーグ編成・試合数・決勝方式の設定を行います。 */
export function TournamentsView({
  players,
  ratingStates,
  tournaments,
  isBusy,
  canEditTournament,
  isSuperAdmin = false,
  onUpdateManagers,
  onCreate,
  onOpen,
  onDelete,
  onUpdate,
  publicationEnabled = false,
  onSaveManaged,
  onPublishManaged,
  managedConflictIds = [],
  onRestoreManaged,
}: TournamentsViewProps) {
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
  const [error, setError] = useState("");
  // 両方のボタンで同じフォーム検証を行い、公開ボタンだけ追加処理を実行します。
  const publishRequestedRef = useRef(false);
  const isPublicationActive = !!publicationEnabled && !!onSaveManaged && !!onPublishManaged;
  const hasManagedConflict = managedConflictIds.includes(editTournamentId);

  const [editTournamentId, setEditTournamentId] = useState("");
  const [adminUsers, setAdminUsers] = useState<AdminUserSummary[]>([]);
  const [adminUsersError, setAdminUsersError] = useState("");
  const [editOwnerUid, setEditOwnerUid] = useState("");
  const [editManagerUids, setEditManagerUids] = useState<string[]>([]);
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
  const [editFinalsCounts, setEditFinalsCounts] = useState<FinalsAdvanceCounts>({});
  const [editFinalsThirdPlaceMatch, setEditFinalsThirdPlaceMatch] = useState(true);
  const [editCollectBeyData, setEditCollectBeyData] = useState(true);
  const [editGrantsNextPlacementRatingProtection, setEditGrantsNextPlacementRatingProtection] = useState(false);
  const [editPlacements, setEditPlacements] = useState<string[]>(["", "", "", ""]);

  /** 管理者一覧は本人のスーパー管理者権限をFirestore Rulesで確認して取得します。 */
  useEffect(() => {
    if (!isSuperAdmin || !onUpdateManagers) {
      return;
    }
    let cancelled = false;
    void listAdminUsers().then((users) => {
      if (!cancelled) {
        setAdminUsers(users);
        setAdminUsersError("");
      }
    }).catch((caughtError: unknown) => {
      if (!cancelled) {
        setAdminUsersError(caughtError instanceof Error
          ? caughtError.message
          : "管理者アカウントを読み込めませんでした。");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin, onUpdateManagers]);

  const activePlayers = useMemo(() => {
    return players.filter((player) => player["is-active"]);
  }, [players]);
  const participantCount = participantIds.length;
  const participantSelectionLimit = tournamentFormat === "tournament-only"
    ? MAX_TOURNAMENT_ONLY_PARTICIPANTS
    : MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS;
  const editParticipantSelectionLimit = editTournamentFormat === "tournament-only"
    ? MAX_TOURNAMENT_ONLY_PARTICIPANTS
    : MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS;
  const hasPreliminary = tournamentFormat !== "tournament-only";
  const hasFinalTournament = tournamentFormat !== "league-only";
  const editHasPreliminary = editTournamentFormat !== "tournament-only";
  const editHasFinalTournament = editTournamentFormat !== "league-only";
  const createDefaultFinalsCounts = defaultFinalsAdvanceCounts(leagueCount, finalsMode, participantCount);
  const editDefaultFinalsCounts = defaultFinalsAdvanceCounts(
    editLeagueCount, editFinalsMode, editParticipantIds.length,
  );
  const createLeagueCapacities = leagueCapacitiesFor(participantCount, leagueCount);
  const editLeagueCapacities = leagueCapacitiesFor(editParticipantIds.length, editLeagueCount);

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
    setEditOwnerUid(target.tournament["owner-uid"] || target.tournament["created-by-uid"] || "");
    setEditManagerUids(target.tournament["manager-uids"] ?? []);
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
    setEditFinalsCounts(target.tournament["finals-advance-counts"] ?? {});
    setEditFinalsThirdPlaceMatch(target.tournament["finals-third-place-match"] !== false);
    setEditCollectBeyData(target.tournament["collect-bey-data"] !== false);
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
      return bundle.tournament["tournament-id"] === editTournamentId
        && (!canEditTournament || canEditTournament(bundle.tournament));
    }) ?? tournaments.find((bundle) => {
      return !canEditTournament || canEditTournament(bundle.tournament);
    });
    if (target) {
      applyEditBundle(target);
    } else {
      setEditTournamentId("");
    }
  }, [tournaments, editTournamentId, canEditTournament]);

  function selectEditTournament(tournamentId: string) {
    const target = tournaments.find((bundle) => bundle.tournament["tournament-id"] === tournamentId);
    if (target && canEditTournament && !canEditTournament(target.tournament)) {
      setError("この大会は閲覧専用です。");
      return;
    }
    if (target) {
      applyEditBundle(target);
    }
  }

  function updateCreateFormat(
    nextParticipantCount: number,
    requestedLeagueCount = leagueCount,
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
    const nextMatchCounts = requestedFormat === "league-and-tournament"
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
      updateCreateFormat(participantCount, plan["league-count"], automaticFormat);
    } else {
      setTournamentFormat(nextFormat);
      updateCreateFormat(participantCount, leagueCount, nextFormat);
    }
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
      setEditFinalsCounts({});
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
    setEditFinalsCounts({});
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
      plan["league-count"],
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

  function toggleEditParticipant(playerId: string) {
    const isSelected = editParticipantIds.includes(playerId);
    if (!isSelected && editParticipantIds.length >= editParticipantSelectionLimit) {
      setError(`参加者は${editParticipantSelectionLimit}名までです。`);
      return;
    }
    const nextParticipantIds = isSelected
      ? editParticipantIds.filter((candidateId) => candidateId !== playerId)
      : [...editParticipantIds, playerId];
    setEditParticipantIds(nextParticipantIds);
    setEditTournamentSeedPlayerIds([]);

    if (editTournamentFormat === "tournament-only") {
      updateEditFormat(nextParticipantIds, 1, "tournament-only");
      return;
    }

    const plan = automaticTournamentPlan(nextParticipantIds.length);
    setEditTournamentFormat(plan["tournament-format"]);
    updateEditFormat(
      nextParticipantIds,
      plan["league-count"],
      plan["tournament-format"],
    );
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

  function changeEditLeagueCount(nextLeagueCount: PreliminaryLeagueCount) {
    setEditLeagueCount(nextLeagueCount);
    const nextMatchCounts = defaultMatchCountsByLeagueSize(
      editParticipantIds.length,
      nextLeagueCount,
    );
    setEditMatchCountsByLeagueSize(nextMatchCounts);
    setEditMatchCount(Object.values(nextMatchCounts).at(0) ?? 0);
    setEditFinalsMode((current) => normalizedFinalsMode(nextLeagueCount, current));
    setEditFinalsCounts({});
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

  /** 大会の進行情報を変更せず、担当管理者の割り当てだけを更新します。 */
  async function handleUpdateManagers(): Promise<void> {
    if (!editBundle || !isSuperAdmin || !onUpdateManagers) {
      return;
    }
    setError("");
    const activeUids = new Set(adminUsers.filter((user) => user.enabled).map((user) => user.uid));
    const isValidOwner = activeUids.has(editOwnerUid);
    const hasInvalidCoManager = editManagerUids.some((uid) => !activeUids.has(uid));
    if (!isValidOwner || hasInvalidCoManager) {
      setError("主担当・共同管理者は有効な管理者アカウントから選択してください。");
      return;
    }
    try {
      await onUpdateManagers({
        "tournament-id": editBundle.tournament["tournament-id"],
        "owner-uid": editOwnerUid,
        "manager-uids": editManagerUids.filter((uid) => uid !== editOwnerUid),
      });
    } catch (caughtError) {
      setError(caughtError instanceof Error
        ? caughtError.message
        : "大会の管理者を変更できませんでした。");
    }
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
      "finals-advance-counts": nextFinalsCounts,
      "finals-third-place-match": editFinalsThirdPlaceMatch,
      "collect-bey-data": editCollectBeyData,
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
      const finalsCountsChanged = JSON.stringify(editBundle.tournament["finals-advance-counts"] ?? {})
        !== JSON.stringify(nextFinalsCounts ?? {});
      const thirdPlaceChanged = (editBundle.tournament["finals-third-place-match"] !== false)
        !== editFinalsThirdPlaceMatch;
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
        || finalsCountsChanged
        || thirdPlaceChanged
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
      const updatedBundle = await onUpdate({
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
        "finals-advance-counts": nextFinalsCounts,
        "finals-third-place-match": editFinalsThirdPlaceMatch,
        "collect-bey-data": editCollectBeyData,
        "placement-player-ids": placementPlayerIds,
      });
      if (isPublicationActive && onSaveManaged && onPublishManaged) {
        if (!updatedBundle) {
          throw new Error("クラウドへ保存する大会情報を取得できませんでした。");
        }
        if (publishRequestedRef.current) {
          await onPublishManaged(updatedBundle);
        } else {
          await onSaveManaged(updatedBundle);
        }
      }
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "大会情報を更新できませんでした。");
    } finally {
      publishRequestedRef.current = false;
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const timestamp = currentTimestamp();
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
      tournaments.map((bundle) => bundle.tournament),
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
      setEditTournamentId(tournamentId);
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
          <TournamentList
            tournaments={tournaments}
            isBusy={isBusy}
            canEditTournament={canEditTournament}
            onOpen={onOpen}
            onEdit={selectEditTournament}
            onDelete={onDelete}
          />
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
                  disabled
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
                    disabled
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
              <>
                <label>
                  <span>決勝トーナメント方式</span>
                  <select
                    value={normalizedFinalsMode(leagueCount, finalsMode)}
                    disabled={leagueCount === 1}
                    onChange={(event) => {
                      setFinalsMode(event.target.value as FinalsAdvanceMode);
                      setFinalsCounts({});
                      setBlankLeagueTemplates([]);
                    }}
                  >
                    <option value="standard">通常配置</option>
                    <option value="balanced">均等人数勝ち上がり</option>
                  </select>
                </label>
                {PRELIMINARY_GROUPS.slice(0, leagueCount).map((groupName, index) => {
                  const maxAdvancing = createLeagueCapacities[index] ?? 0;
                  const preset = createDefaultFinalsCounts[groupName] ?? 0;
                  const selected = finalsCounts[groupName] ?? preset;
                  return (
                    <label key={groupName}>
                      <span>{groupName}リーグ：決勝進出数</span>
                      <select
                        value={selected}
                        onChange={(event) => {
                          setFinalsCounts((current) => ({
                            ...current,
                            [groupName]: Number(event.target.value),
                          }));
                        }}
                      >
                        {Array.from({ length: maxAdvancing + 1 }, (_, count) => (
                          <option key={count} value={count}>{count}名</option>
                        ))}
                      </select>
                    </label>
                  );
                })}
              </>
            )}
          </div>
          {hasFinalTournament && (
            <label className="tournament-setting-option">
              <input
                type="checkbox"
                checked={finalsThirdPlaceMatch}
                onChange={(event) => setFinalsThirdPlaceMatch(event.target.checked)}
              />
              <span>決勝トーナメントで3位決定戦を行う</span>
            </label>
          )}
          <label className="tournament-setting-option">
            <input
              type="checkbox"
              checked={collectBeyData}
              onChange={(event) => setCollectBeyData(event.target.checked)}
            />
            <span>ベイのデータを収集する（採用3ベイ登録・パーツ統計）</span>
          </label>
          {hasPreliminary && hasFinalTournament && (
            <p className="field-note">
              決勝進出人数は各リーグで設定できます。既定の人数は従来の固定配置を使用し、
              変更した場合は進出者をリーグ内順位優先のシード配置にします。合計2名以上で作成してください。
            </p>
          )}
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
              {formatCapacityPreview(participantCount, leagueCount)}。リーグ数と試合数は参加者のチェック人数から自動設定します。
              {tournamentFormat === "league-only" ? " 総当たり順位をそのまま最終順位にします。" : ""}
            </p>
          ) : (
            <p className="field-note">
              参加者を組み分け用レートの高い順にシードし、1位と2位は決勝まで、1〜4位は準決勝まで当たらない配置にします。最大32名です。
            </p>
          )}

          <fieldset className="participant-fieldset">
            <legend>参加者（{participantCount}名）</legend>
            <div className="participant-grid">
              {activePlayers.map((player) => (
                <label className="participant-option" key={player["management-id"]}>
                  <input
                    type="checkbox"
                    checked={participantIds.includes(player["management-id"])}
                    disabled={!participantIds.includes(player["management-id"]) && participantIds.length >= participantSelectionLimit}
                    onChange={() => toggleParticipant(player["management-id"])}
                  />
                  <span>{player["management-id"]}｜{player["player-name"]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {hasPreliminary && participantCount >= 2 && (
            <GroupAssignmentEditor
              leagueCount={leagueCount}
              assignments={groupAssignments}
              participantIds={participantIds}
              assignedPlayerIds={assignedPlayerIds}
              players={players}
              description="現在レートを基準に、保護対象者だけ次回組み分け用レートを適用し、同レートとリーグ境界だけを抽選してA/B/C…へ配置します。抽選後も各枠は手動変更できます。"
              actionLabel="抽選して配置"
              onDraw={drawGroupAssignments}
              onAssign={assignPlayerToGroupSlot}
            />
          )}

          {!!error && <p className="form-error" role="alert">{error}</p>}
          <button
            className="primary-action"
            type="submit"
            disabled={
              isBusy
              || participantCount < 2
              || participantCount > participantSelectionLimit
              || (hasPreliminary && !hasValidMatchCounts)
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
          {isSuperAdmin && onUpdateManagers && (
            <section className="editor-card" aria-label="大会の管理者設定">
              <h4>大会の管理者設定</h4>
              <p className="field-note">
                実際の登録者は履歴として保持します。主担当を変更した場合、以前の主担当は
                共同管理者に追加しない限り編集できなくなります。
              </p>
              <p className="field-note">登録者UID：{editBundle.tournament["created-by-uid"] || "旧大会（記録なし）"}</p>
              {!!adminUsersError && <p role="alert" className="form-error">{adminUsersError}</p>}
              <div className="form-grid">
                <label>
                  <span>主担当の管理者</span>
                  <select
                    aria-label="主担当の管理者"
                    value={editOwnerUid}
                    onChange={(event) => {
                      const nextOwnerUid = event.target.value;
                      setEditOwnerUid(nextOwnerUid);
                      setEditManagerUids((current) => current.filter((uid) => uid !== nextOwnerUid));
                    }}
                  >
                    <option value="">未設定</option>
                    {adminUsers.filter((user) => user.enabled).map((user) => (
                      <option key={user.uid} value={user.uid}>
                        {user["login-id"] || user.uid}（{user.role === "super-admin" ? "スーパー管理者" : "管理者"}）
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <fieldset className="participant-fieldset">
                <legend>共同管理者（複数選択可）</legend>
                <div className="participant-grid">
                  {adminUsers.filter((user) => user.enabled && user.uid !== editOwnerUid).map((user) => (
                    <label key={user.uid} className="participant-check">
                      <input
                        type="checkbox"
                        checked={editManagerUids.includes(user.uid)}
                        onChange={(event) => setEditManagerUids((current) => {
                          if (event.target.checked) {
                            return [...current, user.uid];
                          }
                          return current.filter((uid) => uid !== user.uid);
                        })}
                      />
                      <span>{user["login-id"] || user.uid}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <button
                type="button"
                className="secondary-action"
                disabled={isBusy || !!adminUsersError || !adminUsers.length || !editOwnerUid}
                onClick={() => void handleUpdateManagers()}
              >
                主担当・共同管理者を保存
              </button>
            </section>
          )}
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
              <>
                <label>
                  <span>決勝トーナメント方式</span>
                  <select
                    value={normalizedFinalsMode(editLeagueCount, editFinalsMode)}
                    disabled={editLeagueCount === 1}
                    onChange={(event) => {
                      setEditFinalsMode(event.target.value as FinalsAdvanceMode);
                      setEditFinalsCounts({});
                    }}
                  >
                    <option value="standard">通常配置</option>
                    <option value="balanced">均等人数勝ち上がり</option>
                  </select>
                </label>
                {PRELIMINARY_GROUPS.slice(0, editLeagueCount).map((groupName, index) => {
                  const maxAdvancing = editLeagueCapacities[index] ?? 0;
                  const preset = editDefaultFinalsCounts[groupName] ?? 0;
                  const selected = editFinalsCounts[groupName] ?? preset;
                  return (
                    <label key={groupName}>
                      <span>{groupName}リーグ：決勝進出数（修正）</span>
                      <select
                        value={selected}
                        onChange={(event) => setEditFinalsCounts((current) => ({
                          ...current,
                          [groupName]: Number(event.target.value),
                        }))}
                      >
                        {Array.from({ length: maxAdvancing + 1 }, (_, count) => (
                          <option key={count} value={count}>{count}名</option>
                        ))}
                      </select>
                    </label>
                  );
                })}
              </>
            )}
          </div>
          {editHasFinalTournament && (
            <label className="tournament-setting-option">
              <input
                type="checkbox"
                checked={editFinalsThirdPlaceMatch}
                onChange={(event) => setEditFinalsThirdPlaceMatch(event.target.checked)}
              />
              <span>決勝トーナメントで3位決定戦を行う（修正）</span>
            </label>
          )}
          <label className="tournament-setting-option">
            <input
              type="checkbox"
              checked={editCollectBeyData}
              onChange={(event) => setEditCollectBeyData(event.target.checked)}
            />
            <span>ベイのデータを収集する（修正）</span>
          </label>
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
                    disabled={!editParticipantIds.includes(player["management-id"]) && editParticipantIds.length >= editParticipantSelectionLimit}
                    onChange={() => toggleEditParticipant(player["management-id"])}
                  />
                  <span>{player["management-id"]}｜{player["player-name"]}{player["is-active"] ? "" : "（無効）"}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {editHasPreliminary && (
            <GroupAssignmentEditor
              leagueCount={editLeagueCount}
              assignments={editGroupAssignments}
              participantIds={editParticipantIds}
              assignedPlayerIds={editAssignedPlayerIds}
              players={players}
              description="大会作成時と同じ組み分けレート・境界抽選でA/B/C…へ再配置できます。配置を変えると対戦構造を再生成します。"
              actionLabel="抽選して再配置"
              onDraw={drawEditGroupAssignments}
              onAssign={assignEditPlayerToGroupSlot}
              keyPrefix="edit"
            />
          )}
          <TournamentTransferGuide tournament={editBundle.tournament} players={players} />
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
          {isPublicationActive ? (
            <div className="form-actions">
              {hasManagedConflict && (
                <>
                  <p className="form-error" role="alert">
                    この大会にはFirestoreと異なる端末下書きがあります。
                    勝手に上書きしないため、保存・公開を停止しています。
                  </p>
                  {!!onRestoreManaged && (
                    <button
                      className="secondary-action"
                      type="button"
                      disabled={isBusy}
                      onClick={() => void onRestoreManaged(editTournamentId)}
                    >
                      Firestoreの大会原稿を読み込む
                    </button>
                  )}
                </>
              )}
              <button
                className="secondary-action"
                type="submit"
                disabled={isBusy || hasManagedConflict}
                onClick={() => { publishRequestedRef.current = false; }}
              >
                大会情報を保存
              </button>
              <button
                className="primary-action"
                type="submit"
                disabled={isBusy || hasManagedConflict || !editBundle.tournament["finalized-at"]}
                onClick={() => { publishRequestedRef.current = true; }}
              >
                公開情報を更新（保存＋統計再生成）
              </button>
              <p className="field-note">
                公開情報の更新は、この画面の大会情報を先に保存してから全大会のレート・統計を再生成します。
                未確定大会は公開できません。
              </p>
            </div>
          ) : (
            <button className="primary-action" type="submit" disabled={isBusy}>大会情報を保存</button>
          )}
        </form>
      )}
    </section>
  );
}
