import { useCallback, useEffect, useState } from "react";
import { PRELIMINARY_GROUPS } from "@shared/constants";
import type { FinalsAdvanceMode, FinalsAdvanceCounts, PreliminaryLeagueCount, PreliminaryMatchCountsByLeagueSize, TournamentFormat, TournamentRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { createEmptyGroupAssignments } from "./blankTournamentTemplate";
import { legacyMatchCountsByLeagueSize } from "./tournamentFormModel";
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

  const editBundle = tournaments.find((bundle) => {
    return bundle.tournament["tournament-id"] === editTournamentId;
  }) ?? null;

  const applyEditBundle = useCallback((target: TournamentBundle) => {
    setEditTournamentId(target.tournament["tournament-id"]);
    resetManagers(target.tournament);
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
  }, [resetManagers]);

  useEffect(() => {
    if (!tournaments.length) {
      setEditTournamentId("");
      return;
    }
    // 統合画面では結果・ベイと同じ大会だけを修正します。
    const targetId = mode === "edit" ? selectedTournamentId : editTournamentId;
    const selected = tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === targetId
        && (!canEditTournament || canEditTournament(bundle.tournament));
    });
    const target = mode === "all"
      ? selected ?? tournaments.find(bundle => !canEditTournament || canEditTournament(bundle.tournament))
      : selected;
    if (target) {
      applyEditBundle(target);
    } else {
      setEditTournamentId("");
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
    selectEditTournament,
  };
}
