import type { User } from "firebase/auth";
import type { PartsData } from "@shared/types";
import { lazy, Suspense } from "react";
import type { useWorkspaceController } from "./useWorkspaceController";
import { TournamentDraftPicker } from "@workspace/features/tournament-drafts/TournamentDraftPicker";
import type { workspaceScreens } from "@workspace/features/workspace-navigation/navigation";

const PlayersView = lazy(async () => {
  const module = await import("@workspace/features/players/PlayersView");
  return { default: module.PlayersView };
});

const PartsView = lazy(async () => {
  const module = await import("@workspace/features/parts/PartsView");
  return { default: module.PartsView };
});

const TournamentsView = lazy(async () => {
  const module = await import("@workspace/features/tournaments/TournamentsView");
  return { default: module.TournamentsView };
});

const BeyRegistrationView = lazy(async () => {
  const module = await import("@workspace/features/beys/BeyRegistrationView");
  return { default: module.BeyRegistrationView };
});

const MatchEntryView = lazy(async () => {
  const module = await import("@workspace/features/matches/MatchEntryView");
  return { default: module.MatchEntryView };
});

const ExportView = lazy(async () => {
  const module = await import("@workspace/features/export/ExportView");
  return { default: module.ExportView };
});

const NoticesView = lazy(async () => {
  const module = await import("@workspace/features/notices/NoticesView");
  return { default: module.NoticesView };
});

const StatisticsAdminView = lazy(async () => {
  const module = await import("@workspace/features/legacy-hosting/StatisticsAdminView");
  return { default: module.StatisticsAdminView };
});

const HostingPublishView = lazy(async () => {
  const module = await import("@workspace/features/legacy-hosting/HostingPublishView");
  return { default: module.HostingPublishView };
});

const AdminUsersView = lazy(async () => {
  const module = await import("@workspace/features/admin-users/AdminUsersView");
  return { default: module.AdminUsersView };
});

const StaticAdminUsersView = lazy(async () => {
  const module = await import("@workspace/features/admin-users/StaticAdminUsersView");
  return { default: module.StaticAdminUsersView };
});

interface WorkspaceScreensProps {
  workspace: ReturnType<typeof useWorkspaceController>;
  partsData: PartsData;
  screens: ReturnType<typeof workspaceScreens>;
  currentUid: string;
  isStaticWorkspace: boolean;
  isSuperAdmin: boolean;
  effectiveTournamentMode: "create" | "edit";
  authSettings?: { baseUrl: string; revision: number; user: User };
  showTournamentPublication: boolean;
  openTournament: (id: string) => void;
  openTournamentEditing: () => void;
}

export function WorkspaceScreens({
  workspace, partsData, screens, currentUid, isStaticWorkspace, isSuperAdmin,
  effectiveTournamentMode, authSettings, showTournamentPublication, openTournament, openTournamentEditing,
}: WorkspaceScreensProps) {
  const finalizedTournamentCount = screens.publish
    ? workspace.data.tournaments.reduce((count, bundle) => count + (bundle.tournament["finalized-at"] ? 1 : 0), 0)
    : 0;
  return (
    <Suspense fallback={<div className="workspace-loading" role="status">画面を読み込んでいます…</div>}>
      {isStaticWorkspace && screens.players && (
        <TournamentDraftPicker key="player-drafts" label="選手" isBusy={workspace.isBusy}
          onLoad={() => workspace.handleLoadMasterDrafts("player-drafts")}
          onRestore={summary => workspace.handleRestoreMasterDraft("player-drafts", summary)} />
      )}
      {screens.players && (
        <PlayersView
          integrated={isStaticWorkspace}
          authSettings={authSettings}
          players={workspace.data.players}
          committedPlayers={workspace.committedPlayers}
          pendingCredentials={workspace.pendingCredentials}
          dirtyPlayerIds={workspace.unsyncedPlayerIds}
          protectedPlayerIds={workspace.protectedPlayerIds}
          publishedRatingState={workspace.publishedRatingState}
          isBusy={workspace.isBusy}
          canEditPlayer={workspace.canEditPlayer}
          onSaveDraft={workspace.handleSavePlayerDraft}
          onDeleteDraft={workspace.handleDeletePlayerDraft}
          onApply={workspace.handleApplyPlayers}
        />
      )}
      {isStaticWorkspace && screens.parts && (
        <TournamentDraftPicker key="parts-drafts" label="パーツ" isBusy={workspace.isBusy}
          onLoad={() => workspace.handleLoadMasterDrafts("parts-drafts")}
          onRestore={summary => workspace.handleRestoreMasterDraft("parts-drafts", summary)} />
      )}
      {screens.parts && (
        <PartsView
          integrated={isStaticWorkspace}
          partsData={partsData}
          isDirty={workspace.partsDirty}
          isBusy={workspace.isBusy}
          usedPartIds={workspace.usedPartIds}
          onSaveDraft={workspace.handleSavePartsDraft}
        />
      )}
      {screens.tournaments && (
        <TournamentsView
          players={workspace.data.players}
          ratingStates={workspace.currentRatingStates}
          tournaments={workspace.data.tournaments}
          isBusy={workspace.isBusy}
          canEditTournament={workspace.canEditTournament}
          isSuperAdmin={isSuperAdmin}
          onUpdateManagers={workspace.handleUpdateTournamentManagers}
          mode={isStaticWorkspace ? effectiveTournamentMode : "all"}
          selectedTournamentId={workspace.selectedTournamentId}
          onCreate={async bundle => {
            await workspace.handleCreateTournament(bundle);
            if (isStaticWorkspace) openTournamentEditing();
          }}
          onOpen={openTournament}
          onDelete={workspace.handleDeleteTournament}
          onUpdate={workspace.handleUpdateTournament}
        />
      )}
      {screens.matches && (
        <MatchEntryView
          players={workspace.data.players}
          tournaments={workspace.data.tournaments}
          selectedTournamentId={workspace.selectedTournamentId}
          isBusy={workspace.isBusy}
          canEditTournament={workspace.canEditTournament}
          onSelectTournament={workspace.setSelectedTournamentId}
          onSaveMatch={workspace.handleSaveMatch}
          onFinalizePreliminary={workspace.handleFinalizePreliminary}
          onFinalizeTournament={workspace.handleFinalizeTournament}
        />
      )}
      {screens.beys && (
        <BeyRegistrationView
          integrated={isStaticWorkspace}
          key={isStaticWorkspace ? workspace.selectedTournamentId : "legacy-bey-registration"}
          players={workspace.data.players}
          tournaments={workspace.data.tournaments}
          selectedTournamentId={workspace.selectedTournamentId}
          partsData={partsData}
          isBusy={workspace.isBusy}
          canEditTournament={workspace.canEditTournament}
          onSelectTournament={workspace.setSelectedTournamentId}
          onSaveTournament={workspace.handleSaveBeyTournament}
          onOpenResults={workspace.openResults}
        />
      )}
      {/* Cloudflare版では一時保存と統計自動更新を含む公開に操作を集約します。復旧時は上部の専用ボタンを使用します。 */}
      {showTournamentPublication && (
        <section className="editor-card" aria-label="大会の保存・公開">
          <button type="button" className="secondary-action" disabled={workspace.isBusy}
            onClick={() => void workspace.handleSaveTournamentDraft().catch(() => { /* コントローラーでエラー表示済み */ })}>一時保存</button>
          <button type="button" className="primary-action" disabled={workspace.isBusy}
            onClick={() => void workspace.handleSaveCloudflarePreview(() => {}, true).catch(() => { /* コントローラーでエラー表示済み */ })}>公開</button>
        </section>
      )}
      {screens.export && <ExportView players={workspace.data.players} />}
      {isStaticWorkspace && screens.notices && (
        <TournamentDraftPicker key="notice-drafts" label="お知らせ" isBusy={workspace.isBusy}
          onLoad={() => workspace.handleLoadMasterDrafts("notice-drafts")}
          onRestore={summary => workspace.handleRestoreMasterDraft("notice-drafts", summary)} />
      )}
      {screens.notices && (
        <NoticesView
          integrated={isStaticWorkspace}
          notices={workspace.data.notices}
          isBusy={workspace.isBusy}
          onSave={workspace.handleSaveNotice}
          onDelete={workspace.handleDeleteNotice}
        />
      )}
      {screens.statistics && (
        <StatisticsAdminView
          draft={workspace.statisticsDraft}
          currentSourceKey={workspace.currentStatisticsSourceKey}
          isBusy={workspace.isBusy}
          onGenerate={workspace.handleGenerateStatistics}
        />
      )}
      {screens.adminUsers && (
        isStaticWorkspace
          ? <StaticAdminUsersView currentUid={currentUid} players={workspace.committedPlayers} />
          : <AdminUsersView currentUid={currentUid} players={workspace.committedPlayers} />
      )}
      {screens.publish && (
        <HostingPublishView
          isBusy={workspace.isBusy}
          partsDirty={workspace.partsDirty}
          finalizedTournamentCount={finalizedTournamentCount}
          statisticsGeneratedAt={workspace.statisticsDraft?.data["generated-at"] ?? ""}
          statisticsIsCurrent={!!workspace.statisticsDraft && workspace.statisticsDraft["source-key"] === workspace.currentStatisticsSourceKey}
          onPublish={workspace.handlePublishStaticData}
          onRepublishTournaments={workspace.handleRepublishTournamentStaticData}
        />
      )}
    </Suspense>
  );
}
