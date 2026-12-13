import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MAX_TOURNAMENT_ONLY_PARTICIPANTS } from "@shared/constants";
import { MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS } from "@core/tournament-plan";
import type { FinalsAdvanceMode, FinalsAdvanceCounts, PreliminaryLeagueCount, PreliminaryMatchCountsByLeagueSize, TournamentFormat, TournamentRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { createEmptyGroupAssignments } from "./blankTournamentTemplate";
import { assignedTournamentPlayers } from "./tournamentGroupDraft";
import { tournamentEditFormValues } from "./tournamentFormModel";
import type { TournamentEditorMode } from "./types";

interface TournamentEditDraftOptions {
  tournaments: TournamentBundle[];
  mode: TournamentEditorMode;
  selectedTournamentId: string | undefined;
  canEditTournament: ((tournament: TournamentRecord) => boolean) | undefined;
  onOpen: (tournamentId: string) => void;
  setError: (message: string) => void;
  resetManagers: (tournament: TournamentRecord) => void;
}

/** 編集対象の選択と、大会データを編集フォームへ読み込む処理を管理します。 */
export function useTournamentEditDraft({
  tournaments, mode, selectedTournamentId, canEditTournament, onOpen, setError, resetManagers,
}: TournamentEditDraftOptions) {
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
  const [editFinalsCounts, setEditFinalsCounts] = useState<FinalsAdvanceCounts>({});
  const [editFinalsThirdPlaceMatch, setEditFinalsThirdPlaceMatch] = useState(true);
  const [editCollectBeyData, setEditCollectBeyData] = useState(true);
  const [editGrantsNextPlacementRatingProtection, setEditGrantsNextPlacementRatingProtection] = useState(false);
  const [editPlacements, setEditPlacements] = useState<string[]>(["", "", "", ""]);

  const editParticipantSelectionLimit = editTournamentFormat === "tournament-only"
    ? MAX_TOURNAMENT_ONLY_PARTICIPANTS
    : MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS;
  const editAssignedPlayerIds = useMemo(() => assignedTournamentPlayers(editGroupAssignments), [editGroupAssignments]);
  const appliedTournament = useRef<TournamentRecord | null>(null);
  const editBundle = tournaments.find((bundle) => {
    return bundle.tournament["tournament-id"] === editTournamentId;
  }) ?? null;

  const applyEditBundle = useCallback((target: TournamentBundle) => {
    setEditTournamentId(target.tournament["tournament-id"]);
    resetManagers(target.tournament);
    const form = tournamentEditFormValues(target.tournament);
    setEditName(form.name);
    setEditHeldOn(form.heldOn);
    setEditParticipantIds(form.participantIds);
    setEditTournamentFormat(form.tournamentFormat);
    setEditTournamentSeedPlayerIds(form.tournamentSeedPlayerIds);
    setEditGroupAssignments(form.groupAssignments);
    setEditLeagueCount(form.leagueCount);
    setEditMatchCount(form.matchCount);
    setEditMatchCountsByLeagueSize(form.matchCountsByLeagueSize);
    setEditFinalsMode(form.finalsMode);
    setEditFinalsCounts(form.finalsCounts);
    setEditFinalsThirdPlaceMatch(form.finalsThirdPlaceMatch);
    setEditCollectBeyData(form.collectBeyData);
    setEditGrantsNextPlacementRatingProtection(form.grantsNextPlacementRatingProtection);
    setEditPlacements(form.placements);
    appliedTournament.current = target.tournament;
  }, [resetManagers]);

  useEffect(() => {
    // 統合画面では結果・ベイと同じ大会だけを修正します。
    const targetId = mode === "edit" ? selectedTournamentId : editTournamentId;
    const selected = tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === targetId
        && (!canEditTournament || canEditTournament(bundle.tournament));
    });
    const target = mode === "all"
      ? selected ?? tournaments.find(bundle => !canEditTournament || canEditTournament(bundle.tournament))
      : selected;
    if (!target) {
      appliedTournament.current = null;
      setEditTournamentId("");
      return;
    }
    // 一覧や試合だけが更新されても、同じ大会の編集中の入力は初期化しません。
    if (editTournamentId !== target.tournament["tournament-id"] || appliedTournament.current !== target.tournament) {
      applyEditBundle(target);
    }
  }, [tournaments, editTournamentId, canEditTournament, mode, selectedTournamentId, applyEditBundle]);

  function selectEditTournament(tournamentId: string) {
    const target = tournaments.find((bundle) => bundle.tournament["tournament-id"] === tournamentId);
    if (target && canEditTournament && !canEditTournament(target.tournament)) {
      setError("この大会は閲覧専用です。");
      return;
    }
    if (target) {
      applyEditBundle(target);
      if (mode === "edit") onOpen(tournamentId);
    }
  }

  return {
    editTournamentId,
    setEditTournamentId,
    editName,
    setEditName,
    editHeldOn,
    setEditHeldOn,
    editParticipantIds,
    setEditParticipantIds,
    editGroupAssignments,
    setEditGroupAssignments,
    editTournamentFormat,
    setEditTournamentFormat,
    editTournamentSeedPlayerIds,
    setEditTournamentSeedPlayerIds,
    editLeagueCount,
    setEditLeagueCount,
    editMatchCount,
    setEditMatchCount,
    editMatchCountsByLeagueSize,
    setEditMatchCountsByLeagueSize,
    editFinalsMode,
    setEditFinalsMode,
    editFinalsCounts,
    setEditFinalsCounts,
    editFinalsThirdPlaceMatch,
    setEditFinalsThirdPlaceMatch,
    editCollectBeyData,
    setEditCollectBeyData,
    editGrantsNextPlacementRatingProtection,
    setEditGrantsNextPlacementRatingProtection,
    editPlacements,
    setEditPlacements,
    editBundle,
    editParticipantSelectionLimit,
    editAssignedPlayerIds,
    selectEditTournament,
  };
}
