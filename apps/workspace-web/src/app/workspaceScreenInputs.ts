import type { PartsData } from "@shared/types";
import type { useWorkspaceController } from "./useWorkspaceController";

type WorkspaceController = ReturnType<typeof useWorkspaceController>;
type WorkspaceWithParts = WorkspaceController & { partsData: PartsData };

export function workspaceHasParts(workspace: WorkspaceController): workspace is WorkspaceWithParts {
  return !!workspace.partsData;
}

// シェルの再読込・復旧などを画面の切り替え先へ渡さない。
export function workspaceScreenInputs(workspace: WorkspaceWithParts) {
  return {
    data: {
      tournaments: workspace.data.tournaments,
      players: workspace.data.players,
      notices: workspace.data.notices,
    },
    partsData: workspace.partsData,
    isBusy: workspace.isBusy,
    handleLoadMasterDrafts: workspace.handleLoadMasterDrafts,
    handleRestoreMasterDraft: workspace.handleRestoreMasterDraft,
    committedPlayers: workspace.committedPlayers,
    pendingCredentials: workspace.pendingCredentials,
    unsyncedPlayerIds: workspace.unsyncedPlayerIds,
    protectedPlayerIds: workspace.protectedPlayerIds,
    publishedRatingState: workspace.publishedRatingState,
    canEditPlayer: workspace.canEditPlayer,
    handleSavePlayerDraft: workspace.handleSavePlayerDraft,
    handleDeletePlayerDraft: workspace.handleDeletePlayerDraft,
    handleApplyPlayers: workspace.handleApplyPlayers,
    partsDirty: workspace.partsDirty,
    usedPartIds: workspace.usedPartIds,
    handleSavePartsDraft: workspace.handleSavePartsDraft,
    currentRatingStates: workspace.currentRatingStates,
    canEditTournament: workspace.canEditTournament,
    handleUpdateTournamentManagers: workspace.handleUpdateTournamentManagers,
    selectedTournamentId: workspace.selectedTournamentId,
    handleCreateTournament: workspace.handleCreateTournament,
    handleDeleteTournament: workspace.handleDeleteTournament,
    handleUpdateTournament: workspace.handleUpdateTournament,
    setSelectedTournamentId: workspace.setSelectedTournamentId,
    handleSaveMatch: workspace.handleSaveMatch,
    handleFinalizePreliminary: workspace.handleFinalizePreliminary,
    handleFinalizeTournament: workspace.handleFinalizeTournament,
    handleSaveBeyTournament: workspace.handleSaveBeyTournament,
    openResults: workspace.openResults,
    handleSaveTournamentDraft: workspace.handleSaveTournamentDraft,
    handleSaveCloudflarePreview: workspace.handleSaveCloudflarePreview,
    handleSaveNotice: workspace.handleSaveNotice,
    handleDeleteNotice: workspace.handleDeleteNotice,
    statisticsDraft: workspace.statisticsDraft,
    currentStatisticsSourceKey: workspace.currentStatisticsSourceKey,
    handleGenerateStatistics: workspace.handleGenerateStatistics,
    handlePublishStaticData: workspace.handlePublishStaticData,
    handleRepublishTournamentStaticData: workspace.handleRepublishTournamentStaticData,
  };
}
