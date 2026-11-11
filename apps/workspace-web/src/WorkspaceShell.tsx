import packageJson from "../../../package.json";
import type { User } from "firebase/auth";
import { lazy, Suspense } from "react";
import { signOutWorkspace } from "@workspace/lib/firebase";
import { useWorkspaceController } from "@workspace/app/useWorkspaceController";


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
  const module = await import("@workspace/features/statistics/StatisticsAdminView");
  return { default: module.StatisticsAdminView };
});

const PublishView = lazy(async () => {
  const module = await import("@workspace/features/publish/PublishView");
  return { default: module.PublishView };
});

interface WorkspaceShellProps {
  user: User;
}

const NAVIGATION = [
  ["players", "選手"],
  ["parts", "パーツ"],
  ["tournaments", "大会"],
  ["beys", "ベイ登録"],
  ["matches", "結果"],
  ["export", "出力"],
  ["notices", "お知らせ"],
  ["statistics", "統計"],
  ["publish", "公開"],
] as const;

export function WorkspaceShell({ user }: WorkspaceShellProps) {
  const workspace = useWorkspaceController();

  if (workspace.isLoading) {
    return <main className="workspace-loading" role="status">読み込み中…</main>;
  }
  if (workspace.loadState === "failed" || !workspace.partsData) {
    return (
      <main className="workspace-loading">
        <div className="load-error-card" role="alert">
          <strong>管理データを読み込めませんでした。</strong>
          <span>{workspace.error || "データの整合性を確認できませんでした。"}</span>
          <p>データ保護のため操作・公開・自動保存を停止しています。読み込みを再試行してください。</p>
          <button className="secondary-action" type="button" onClick={() => void workspace.refreshData()}>
            再読み込み
          </button>
        </div>
      </main>
    );
  }

  const finalizedTournamentCount = workspace.data.tournaments.filter((bundle) => {
    return !!bundle.tournament["finalized-at"];
  }).length;

  return (
    <div className="workspace-shell">
      <header className="workspace-header">
        <div><span className="workspace-mark">W</span><strong>BEYRate Workspace {packageJson.version}</strong></div>
        <div className="header-actions">
          <button type="button" disabled={workspace.isBusy} onClick={() => void workspace.handleRestoreTerminalDataFromCloud()}>クラウドから端末復元</button>
          <button type="button" onClick={() => void workspace.refreshData()}>再読込</button>
          <button type="button" onClick={() => void signOutWorkspace()}>終了</button>
        </div>
      </header>

      <nav className="workspace-nav workspace-nav--nine" aria-label="操作メニュー">
        {NAVIGATION.map(([page, label]) => (
          <button
            key={page}
            className={workspace.currentPage === page ? "active" : ""}
            type="button"
            onClick={() => workspace.setCurrentPage(page)}
          >
            {label}
          </button>
        ))}
      </nav>

      <main className="workspace-main">
        {!!workspace.error && <p className="workspace-error" role="alert">{workspace.error}</p>}
        {!!workspace.status && <p className="workspace-status" role="status">{workspace.status}</p>}

        <Suspense fallback={<div className="workspace-loading" role="status">画面を読み込んでいます…</div>}>
        {workspace.currentPage === "players" && (
          <PlayersView
            players={workspace.data.players}
            committedPlayers={workspace.committedPlayers}
            pendingCredentials={workspace.pendingCredentials}
            dirtyPlayerIds={workspace.unsyncedPlayerIds}
            protectedPlayerIds={workspace.protectedPlayerIds}
            publishedRatingState={workspace.publishedRatingState}
            isBusy={workspace.isBusy}
            onSaveDraft={workspace.handleSavePlayerDraft}
            onDeleteDraft={workspace.handleDeletePlayerDraft}
            onApply={workspace.handleApplyPlayers}
          />
        )}
        {workspace.currentPage === "parts" && (
          <PartsView
            partsData={workspace.partsData}
            isDirty={workspace.partsDirty}
            isBusy={workspace.isBusy}
            usedPartIds={workspace.usedPartIds}
            onSaveDraft={workspace.handleSavePartsDraft}
          />
        )}
        {workspace.currentPage === "tournaments" && (
          <TournamentsView
            players={workspace.data.players}
            ratingStates={workspace.currentRatingStates}
            tournaments={workspace.data.tournaments}
            isBusy={workspace.isBusy}
            onCreate={workspace.handleCreateTournament}
            onOpen={workspace.openTournament}
            onDelete={workspace.handleDeleteTournament}
            onUpdate={workspace.handleUpdateTournament}
          />
        )}
        {workspace.currentPage === "beys" && (
          <BeyRegistrationView
            players={workspace.data.players}
            tournaments={workspace.data.tournaments}
            selectedTournamentId={workspace.selectedTournamentId}
            partsData={workspace.partsData}
            isBusy={workspace.isBusy}
            onSelectTournament={workspace.setSelectedTournamentId}
            onSaveTournament={workspace.handleSaveBeyTournament}
            onOpenResults={workspace.openResults}
          />
        )}
        {workspace.currentPage === "matches" && (
          <MatchEntryView
            players={workspace.data.players}
            tournaments={workspace.data.tournaments}
            selectedTournamentId={workspace.selectedTournamentId}
            isBusy={workspace.isBusy}
            onSelectTournament={workspace.setSelectedTournamentId}
            onSaveMatch={workspace.handleSaveMatch}
            onFinalizePreliminary={workspace.handleFinalizePreliminary}
            onFinalizeTournament={workspace.handleFinalizeTournament}
          />
        )}
        {workspace.currentPage === "export" && <ExportView players={workspace.data.players} />}
        {workspace.currentPage === "notices" && (
          <NoticesView
            notices={workspace.data.notices}
            isBusy={workspace.isBusy}
            onSave={workspace.handleSaveNotice}
            onDelete={workspace.handleDeleteNotice}
          />
        )}
        {workspace.currentPage === "statistics" && (
          <StatisticsAdminView
            draft={workspace.statisticsDraft}
            currentSourceKey={workspace.currentStatisticsSourceKey}
            isBusy={workspace.isBusy}
            onGenerate={workspace.handleGenerateStatistics}
          />
        )}
        {workspace.currentPage === "publish" && (
          <PublishView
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
      </main>

      <footer className="workspace-footer">
        <span>{user.email?.split("@").at(0)}</span>
        <span>端末内 = 大会・お知らせ作業 / Hosting = 公開データ / Firestore = 認証・選手・鍵</span>
      </footer>
    </div>
  );
}
