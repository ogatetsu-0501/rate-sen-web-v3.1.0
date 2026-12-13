import type { Dispatch, SetStateAction } from "react";
import type { MatchRecord, TournamentRecord } from "@shared/types";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import { applyWorkspaceMatchResult, finalizeWorkspacePreliminary, finalizeWorkspaceTournament } from "./workspaceMatchChanges";

interface WorkspaceMatchActionsOptions {
  data: WorkspaceData;
  setData: Dispatch<SetStateAction<WorkspaceData>>;
  assertCanEditTournament: (tournament: TournamentRecord) => void;
  replaceTournamentBundle: (data: WorkspaceData, bundle: TournamentBundle) => WorkspaceData;
  recalculateWorkspaceInWorker: (data: WorkspaceData) => Promise<WorkspaceData>;
  captureCurrent: () => () => boolean;
  runBusy: (action: () => Promise<void>, message: string, isCurrent?: () => boolean) => Promise<void>;
}

/** 大会の試合入力・順位確定だけを制御する。保存先や公開は持たない。 */
export function createWorkspaceMatchActions({
  data, setData, assertCanEditTournament, replaceTournamentBundle, recalculateWorkspaceInWorker, runBusy, captureCurrent,
}: WorkspaceMatchActionsOptions) {
  async function handleSaveMatch(tournamentId: string, match: MatchRecord) {
    const isCurrent = captureCurrent();
    await runBusy(async () => {
      const targetBundle = data.tournaments.find((bundle) => {
        return bundle.tournament["tournament-id"] === tournamentId;
      });
      if (!targetBundle) {
        throw new Error("大会が見つかりません。");
      }
      assertCanEditTournament(targetBundle.tournament);
      const updatedBundle = applyWorkspaceMatchResult(targetBundle, match);
      if (updatedBundle.tournament["finalized-at"]) {
        const recalculated = await recalculateWorkspaceInWorker(replaceTournamentBundle(data, updatedBundle));
        if (isCurrent()) setData(recalculated);
        return;
      }
      setData((currentData) => replaceTournamentBundle(currentData, updatedBundle));
    }, data.tournaments.find((bundle) => bundle.tournament["tournament-id"] === tournamentId)?.tournament["finalized-at"]
      ? "確定済み結果を修正し、全確定大会のレートを再計算しました。"
      : "結果を端末内へ保存しました。", isCurrent);
  }

  async function handleFinalizePreliminary(tournament: TournamentRecord, matches: MatchRecord[]) {
    const existing = data.tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === tournament["tournament-id"];
    });
    if (!existing) {
      throw new Error("大会が見つかりません。");
    }
    assertCanEditTournament(existing.tournament);
    const tournamentFormat = tournament["tournament-format"] ?? "league-and-tournament";
    const successMessage = tournamentFormat === "league-only"
      ? "総当たり順位を確定しました。大会順位を確認して確定してください。"
      : "予選順位を確定し、決勝カードを作成しました。";
    await runBusy(async () => {
      const updatedBundle = finalizeWorkspacePreliminary(existing, tournament, matches);
      setData((currentData) => replaceTournamentBundle(currentData, updatedBundle));
    }, successMessage);
  }

  async function handleFinalizeTournament(bundle: TournamentBundle) {
    const existing = data.tournaments.find((candidate) => {
      return candidate.tournament["tournament-id"] === bundle.tournament["tournament-id"];
    });
    if (!existing) {
      throw new Error("大会が見つかりません。");
    }
    assertCanEditTournament(existing.tournament);
    const isCurrent = captureCurrent();
    await runBusy(async () => {
      const finalizedBundle = finalizeWorkspaceTournament(existing);
      const recalculated = await recalculateWorkspaceInWorker(replaceTournamentBundle(data, finalizedBundle));
      if (isCurrent()) setData(recalculated);
    }, "大会を確定し、レートを更新しました。スコアと採用ベイは公開時に月単位で暗号化されます。", isCurrent);
  }

  return { handleSaveMatch, handleFinalizePreliminary, handleFinalizeTournament };
}
