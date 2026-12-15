import type { Dispatch, SetStateAction } from "react";
import type { WorkspacePageKey } from "@workspace/features/workspace-navigation/navigation";
import { currentTimestamp } from "@shared/date";
import type { TournamentRecord, WorkspaceAccess } from "@shared/types";
import type { listAdminUsers as loadAdminUsers } from "@workspace/lib/firebase/adminUsers";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import type { TournamentManagersUpdateInput, TournamentUpdateInput } from "./types";
import { buildEditedTournamentBundle, tournamentStructureChanged } from "./tournamentEditApplication";
import { assertTournamentManagerSelection, buildOwnedTournamentDraft, buildTournamentBeyEdit, buildTournamentManagersEdit } from "./workspaceTournamentChanges";

interface WorkspaceTournamentActionsOptions {
  access: WorkspaceAccess;
  isStaticWorkspace: boolean;
  hasActiveDraft: boolean;
  data: WorkspaceData;
  selectedTournamentId: string;
  setData: Dispatch<SetStateAction<WorkspaceData>>;
  setSelectedTournamentId: (id: string) => void;
  setCurrentPage: (page: WorkspacePageKey) => void;
  assertCanManageGlobal: () => void;
  assertCanEditTournament: (tournament: TournamentRecord) => void;
  captureCurrent: () => () => boolean;
  runBusy: (action: () => Promise<void>, message: string, isCurrent?: () => boolean) => Promise<void>;
  replaceTournamentBundle: (data: WorkspaceData, bundle: TournamentBundle) => WorkspaceData;
  recalculateWorkspaceInWorker: (data: WorkspaceData) => Promise<WorkspaceData>;
  listAdminUsers: typeof loadAdminUsers;
}

/** 大会の作成・編集・削除。試合入力、保存先、公開経路はここでは扱わない。 */
export function createWorkspaceTournamentActions({
  access, isStaticWorkspace, hasActiveDraft, data, selectedTournamentId, setData, setSelectedTournamentId,
  setCurrentPage, assertCanManageGlobal, assertCanEditTournament, runBusy, replaceTournamentBundle,
  recalculateWorkspaceInWorker, listAdminUsers, captureCurrent,
}: WorkspaceTournamentActionsOptions) {
  async function handleCreateTournament(bundle: TournamentBundle) {
    if (isStaticWorkspace && hasActiveDraft) throw new Error("一時保存を確定または破棄してください。");
    await runBusy(async () => {
      const createdBundle = buildOwnedTournamentDraft(bundle, access.uid);
      setData((currentData) => ({
        ...currentData,
        tournaments: [createdBundle, ...currentData.tournaments],
      }));
      setSelectedTournamentId(createdBundle.tournament["tournament-id"]);
      setCurrentPage("matches");
    }, "大会の対戦構造を端末内へ作成しました。結果入力を開始できます。採用ベイは後から登録できます。");
  }

  /**
   * スーパー管理者だけが大会の主担当を移管し、共同管理者を変更できます。
   * 作成者UIDは改変せず、選手・試合・レート計算にも影響させません。
   */
  async function handleUpdateTournamentManagers(input: TournamentManagersUpdateInput): Promise<void> {
    assertCanManageGlobal();
    const existing = data.tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === input["tournament-id"];
    });
    if (!existing) {
      throw new Error("対象の大会が見つかりません。");
    }
    assertTournamentManagerSelection(input);
    const isCurrent = captureCurrent();

    await runBusy(async () => {
      const users = await listAdminUsers();
      if (!isCurrent()) return;
      const enabledUids = new Set(users.filter((user) => user.enabled).map((user) => user.uid));
      const changed = buildTournamentManagersEdit(existing, input, enabledUids, currentTimestamp);
      setData((currentData) => replaceTournamentBundle(currentData, changed));
    }, "大会の主担当・共同管理者を更新しました。公開済み大会は次回の公開時に反映されます。", isCurrent);
  }

  async function handleUpdateTournament(input: TournamentUpdateInput) {
    const targetBundle = data.tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === input["tournament-id"];
    });
    if (!targetBundle) {
      throw new Error("修正対象の大会が見つかりません。");
    }
    assertCanEditTournament(targetBundle.tournament);

    const structureChanged = tournamentStructureChanged(targetBundle.tournament, input);
    const dateChanged = targetBundle.tournament["held-on"] !== input["held-on"];
    let successMessage = "大会情報を端末内へ保存しました。";
    if (structureChanged) {
      successMessage = "大会形式を変更し、対戦構造を再生成しました。結果入力を開始できます。採用ベイは後から登録できます。";
    } else if (dateChanged && targetBundle.tournament["finalized-at"]) {
      successMessage = "開催日を変更し、全確定大会のレートを再計算しました。";
    }

    const isCurrent = captureCurrent();
    await runBusy(async () => {
      const wasFinalized = !!targetBundle.tournament["finalized-at"];
      const nextBundle = buildEditedTournamentBundle(targetBundle, input, currentTimestamp(), structureChanged);
      let nextData = replaceTournamentBundle(data, nextBundle);
      if (wasFinalized && (structureChanged || dateChanged)) {
        nextData = await recalculateWorkspaceInWorker(nextData);
      }
      if (!isCurrent()) return;
      setData(nextData);
      if (structureChanged) {
        setSelectedTournamentId(nextBundle.tournament["tournament-id"]);
        setCurrentPage("matches");
      }
    }, successMessage, isCurrent);
  }

  async function handleSaveBeyTournament(tournament: TournamentRecord) {
    await runBusy(async () => {
      const existingBundle = data.tournaments.find((bundle) => {
        return bundle.tournament["tournament-id"] === tournament["tournament-id"];
      });
      if (!existingBundle) {
        throw new Error("大会が見つかりません。");
      }
      assertCanEditTournament(existingBundle.tournament);
      const updated = buildTournamentBeyEdit(existingBundle, tournament, currentTimestamp());
      setData((currentData) => replaceTournamentBundle(currentData, updated));
    }, tournament["finalized-at"]
      ? "採用ベイを修正しました。レート再計算は不要です。次回公開時に月別JSONへ反映します。"
      : "採用ベイを端末内へ保存しました。");
  }

  async function handleDeleteTournament(bundle: TournamentBundle) {
    const existing = data.tournaments.find((candidate) => {
      return candidate.tournament["tournament-id"] === bundle.tournament["tournament-id"];
    });
    if (!existing) {
      throw new Error("大会が見つかりません。");
    }
    assertCanEditTournament(existing.tournament);
    const isCurrent = captureCurrent();
    await runBusy(async () => {
      const wasFinalized = !!existing.tournament["finalized-at"];
      let nextData: WorkspaceData = {
        ...data,
        tournaments: data.tournaments.filter((candidate) => {
          return candidate.tournament["tournament-id"] !== bundle.tournament["tournament-id"];
        }),
      };
      if (wasFinalized) {
        nextData = await recalculateWorkspaceInWorker(nextData);
      }
      if (!isCurrent()) return;
      setData(nextData);
      if (selectedTournamentId === bundle.tournament["tournament-id"]) {
        setSelectedTournamentId(nextData.tournaments.at(0)?.tournament["tournament-id"] ?? "");
      }
    }, bundle.tournament["finalized-at"]
      ? "大会を削除し、全確定大会のレートを再計算しました。"
      : "未確定大会を削除しました。", isCurrent);
  }

  return { handleCreateTournament, handleUpdateTournamentManagers, handleUpdateTournament, handleSaveBeyTournament, handleDeleteTournament };
}
