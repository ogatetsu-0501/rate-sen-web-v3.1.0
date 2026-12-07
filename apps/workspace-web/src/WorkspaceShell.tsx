import packageJson from "../../../package.json";
import type { User } from "firebase/auth";
import type { WorkspaceAccess } from "@shared/types";
import { canManageGlobalData } from "@shared/access";
import { lazy, Suspense, useState } from "react";
import { workspaceActivePage, workspaceNavigation } from "@workspace/features/workspace-navigation/navigation";
import { TournamentDraftPicker } from "@workspace/features/tournament-drafts/TournamentDraftPicker";
import { signOutWorkspace } from "@workspace/lib/firebase";
import { useWorkspaceController } from "@workspace/app/useWorkspaceController";
import { readWorkspaceConnection } from "@workspace/app/workspaceConnection";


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

const AdminUsersView = lazy(async () => {
  const module = await import("@workspace/features/admin-users/AdminUsersView");
  return { default: module.AdminUsersView };
});

const StaticAdminUsersView = lazy(async () => {
  const module = await import("@workspace/features/admin-users/StaticAdminUsersView");
  return { default: module.StaticAdminUsersView };
});

interface WorkspaceShellProps {
  user: User;
  access?: WorkspaceAccess;
}

export function WorkspaceShell({ user, access }: WorkspaceShellProps) {
  // 従来の単体画面テストはaccessを省略します。通常運用ではAuthGateから必ず渡します。
  const currentAccess = access ?? { uid: user.uid, role: "super-admin" as const };
  const isSuperAdmin = canManageGlobalData(currentAccess);
  const workspace = useWorkspaceController(currentAccess);
  const [tournamentMode, setTournamentMode] = useState<"create" | "edit">("create");
  const { mode, apiBaseUrl: authBaseUrl } = readWorkspaceConnection();
  const isStaticWorkspace = mode !== "legacy-hosting";
  const draftKind = workspace.activeDraft?.["draft-kind"];
  const canPublishMaster = isStaticWorkspace && (draftKind === "player-drafts"
    || (isSuperAdmin && (draftKind === "parts-drafts" || draftKind === "notice-drafts")));

  const canRecoverTournament = isStaticWorkspace && draftKind === "tournament-drafts"
    && !!workspace.activeDraft?.["is-publishing"] && !!workspace.activeDraft?.["commit-started"];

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
          {!!workspace.activeDraft && <button type="button" className="secondary-action" disabled={workspace.isBusy || !!workspace.activeDraft?.["is-publishing"]} onClick={() => void workspace.handleDiscardActiveDraft()}>一時保存を破棄</button>}
          {canPublishMaster && workspace.activeDraft?.["is-publishing"] && (
            <button type="button" className="primary-action" disabled={workspace.isBusy} onClick={() => void workspace.handlePublishMasterDraft()}>公開情報を更新（再試行）</button>
          )}
          {canRecoverTournament && (
            <button type="button" className="primary-action" disabled={workspace.isBusy} onClick={() => void workspace.handleRecoverTournamentPublication()}>大会の公開を再試行</button>
          )}
          <button className="secondary-action" type="button" onClick={() => void workspace.refreshData()}>
            再読み込み
          </button>
        </div>
      </main>
    );
  }

  const selectedBundle = workspace.data.tournaments.find(bundle =>
    bundle.tournament["tournament-id"] === workspace.selectedTournamentId);
  const canSaveSelected = !!selectedBundle && workspace.canEditTournament(selectedBundle.tournament);
  const activePage = workspaceActivePage(workspace.currentPage, isStaticWorkspace);
  const isIntegratedTournament = isStaticWorkspace && activePage === "tournaments";
  const activeDraft = isStaticWorkspace ? workspace.activeDraft : undefined;
  const isTournamentDraft = activeDraft?.["draft-kind"] === "tournament-drafts";
  // 削除予定の記事は編集フォームがなくなるため、上部から確定できるようにします。
  const isNoticeDeletion = activeDraft?.["draft-kind"] === "notice-drafts"
    && !workspace.data.notices.some(notice => notice["notice-id"] === activeDraft["target-id"]);
  const showMasterRecovery = canPublishMaster && (!!activeDraft?.["is-publishing"] || isNoticeDeletion);
  const effectiveTournamentMode = isTournamentDraft ? "edit" : tournamentMode;
  const showTournamentWorkflow = isIntegratedTournament && effectiveTournamentMode === "edit" && !!selectedBundle;
  const isLockedPage = !!activeDraft && activePage !== "export" && activePage !== ({
    "tournament-drafts": "tournaments", "player-drafts": "players", "parts-drafts": "parts", "notice-drafts": "notices",
  } as const)[activeDraft["draft-kind"]];
  const navigation = workspaceNavigation(isStaticWorkspace, isSuperAdmin);
  const authRevision = workspace.data["cloudflare-preview-revision"];
  // 認証専用フォームには確定版と接続先が揃った場合だけ設定を渡します。
  const canManagePlayerAuth = !!authBaseUrl && !!authRevision && !activeDraft
    && mode === "static-active";

  // 旧画面と同じコントローラーを利用し、Cloudflare版だけタブ内で遷移します。
  function openTournament(tournamentId: string) {
    if (isStaticWorkspace) setTournamentMode("edit");
    workspace.openTournament(tournamentId);
  }

  const finalizedTournamentCount = workspace.data.tournaments.filter((bundle) => {
    return !!bundle.tournament["finalized-at"];
  }).length;

  return (
    <div className="workspace-shell">
      <header className="workspace-header">
        <div><span className="workspace-mark">W</span><strong>BEYRate Workspace {packageJson.version}</strong></div>
        <div className="header-actions">
          {isSuperAdmin && !activeDraft && (
            <button type="button" disabled={workspace.isBusy} onClick={() => void workspace.handleRestoreTerminalDataFromCloud()}>クラウドから端末復元</button>
          )}
          <button type="button" onClick={() => void workspace.refreshData()}>再読込</button>
          <button type="button" onClick={() => void signOutWorkspace()}>終了</button>
        </div>
      </header>

      <nav className={isStaticWorkspace ? "workspace-nav workspace-nav--integrated" : "workspace-nav workspace-nav--nine"} aria-label="操作メニュー">
        {navigation.map(([page, label]) => (
          <button
            key={page}
            className={activePage === page ? "active" : ""}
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
        {!!activeDraft && <section className="editor-card">
          <p>一時保存中です。対象を確定または破棄するまで他の編集はできません。</p>
          {showMasterRecovery && <button type="button" className="primary-action" disabled={workspace.isBusy}
            onClick={() => void workspace.handlePublishMasterDraft()}>{activeDraft["is-publishing"] ? "公開を再試行" : "公開"}</button>}
          {canRecoverTournament && <button type="button" className="primary-action" disabled={workspace.isBusy}
            onClick={() => void workspace.handleRecoverTournamentPublication()}>大会の公開を再試行</button>}
          <button type="button" className="secondary-action" disabled={workspace.isBusy || !!workspace.activeDraft?.["is-publishing"]} onClick={() => void workspace.handleDiscardActiveDraft()}>一時保存を破棄</button>
        </section>}
        {isLockedPage && <p className="field-note">別のデータを編集中のため、この画面の編集操作は停止しています。</p>}
        <fieldset disabled={isLockedPage || canRecoverTournament || (canPublishMaster && !!activeDraft?.["is-publishing"])} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}> 

        {isIntegratedTournament && (
          <div className="workspace-submenu">
            <button type="button" className="secondary-action" aria-pressed={tournamentMode === "create"}
              disabled={workspace.isBusy || !!activeDraft} onClick={() => setTournamentMode("create")}>新規作成</button>
            <button type="button" className="secondary-action" aria-pressed={tournamentMode === "edit"}
              disabled={workspace.isBusy} onClick={() => setTournamentMode("edit")}>修正・復元</button>
          </div>
        )}
        {isIntegratedTournament && tournamentMode === "edit" && (
          <TournamentDraftPicker isBusy={workspace.isBusy}
            onLoad={workspace.handleLoadTournamentDrafts}
            onRestore={workspace.handleRestoreTournamentDraft} />
        )}

        <Suspense fallback={<div className="workspace-loading" role="status">画面を読み込んでいます…</div>}>
        {isStaticWorkspace && workspace.currentPage === "players" && (
          <TournamentDraftPicker key="player-drafts" label="選手" isBusy={workspace.isBusy}
            onLoad={() => workspace.handleLoadMasterDrafts("player-drafts")}
            onRestore={summary => workspace.handleRestoreMasterDraft("player-drafts", summary)} />
        )}
        {workspace.currentPage === "players" && (
          <PlayersView
            integrated={isStaticWorkspace}
            authSettings={canManagePlayerAuth && authBaseUrl && authRevision ? {
              baseUrl: authBaseUrl, revision: authRevision, user,
            } : undefined}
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
        {isStaticWorkspace && isSuperAdmin && workspace.currentPage === "parts" && (
          <TournamentDraftPicker key="parts-drafts" label="パーツ" isBusy={workspace.isBusy}
            onLoad={() => workspace.handleLoadMasterDrafts("parts-drafts")}
            onRestore={summary => workspace.handleRestoreMasterDraft("parts-drafts", summary)} />
        )}
        {isSuperAdmin && workspace.currentPage === "parts" && (
          <PartsView
            integrated={isStaticWorkspace}
            partsData={workspace.partsData}
            isDirty={workspace.partsDirty}
            isBusy={workspace.isBusy}
            usedPartIds={workspace.usedPartIds}
            onSaveDraft={workspace.handleSavePartsDraft}
          />
        )}
        {activePage === "tournaments" && (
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
              if (isStaticWorkspace) setTournamentMode("edit");
            }}
            onOpen={openTournament}
            onDelete={workspace.handleDeleteTournament}
            onUpdate={workspace.handleUpdateTournament}
          />
        )}
        {((!isStaticWorkspace && workspace.currentPage === "matches") || showTournamentWorkflow) && (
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
        {((!isStaticWorkspace && workspace.currentPage === "beys") || showTournamentWorkflow) && (
          <BeyRegistrationView
            integrated={isStaticWorkspace}
            key={isStaticWorkspace ? workspace.selectedTournamentId : "legacy-bey-registration"}
            players={workspace.data.players}
            tournaments={workspace.data.tournaments}
            selectedTournamentId={workspace.selectedTournamentId}
            partsData={workspace.partsData}
            isBusy={workspace.isBusy}
            canEditTournament={workspace.canEditTournament}
            onSelectTournament={workspace.setSelectedTournamentId}
            onSaveTournament={workspace.handleSaveBeyTournament}
            onOpenResults={workspace.openResults}
          />
        )}
        {/* Cloudflare版では一時保存と統計自動更新を含む公開に操作を集約します。復旧時は上部の専用ボタンを使用します。 */}
        {showTournamentWorkflow && canSaveSelected && !canRecoverTournament && (
          <section className="editor-card" aria-label="大会の保存・公開">
            <button type="button" className="secondary-action" disabled={workspace.isBusy}
              onClick={() => void workspace.handleSaveTournamentDraft().catch(() => { /* コントローラーでエラー表示済み */ })}>一時保存</button>
            <button type="button" className="primary-action" disabled={workspace.isBusy}
              onClick={() => void workspace.handleSaveCloudflarePreview(() => {}, true).catch(() => { /* コントローラーでエラー表示済み */ })}>公開</button>
          </section>
        )}
        {workspace.currentPage === "export" && <ExportView players={workspace.data.players} />}
        {isStaticWorkspace && isSuperAdmin && workspace.currentPage === "notices" && (
          <TournamentDraftPicker key="notice-drafts" label="お知らせ" isBusy={workspace.isBusy}
            onLoad={() => workspace.handleLoadMasterDrafts("notice-drafts")}
            onRestore={summary => workspace.handleRestoreMasterDraft("notice-drafts", summary)} />
        )}
        {isSuperAdmin && workspace.currentPage === "notices" && (
          <NoticesView
            integrated={isStaticWorkspace}
            notices={workspace.data.notices}
            isBusy={workspace.isBusy}
            onSave={workspace.handleSaveNotice}
            onDelete={workspace.handleDeleteNotice}
          />
        )}
        {isSuperAdmin && !isStaticWorkspace && workspace.currentPage === "statistics" && (
          <StatisticsAdminView
            draft={workspace.statisticsDraft}
            currentSourceKey={workspace.currentStatisticsSourceKey}
            isBusy={workspace.isBusy}
            onGenerate={workspace.handleGenerateStatistics}
          />
        )}
        {isSuperAdmin && workspace.currentPage === "admin-users" && (
          isStaticWorkspace
            ? <StaticAdminUsersView currentUid={currentAccess.uid} players={workspace.committedPlayers} />
            : <AdminUsersView currentUid={currentAccess.uid} players={workspace.committedPlayers} />
        )}
        {isSuperAdmin && !isStaticWorkspace && workspace.currentPage === "publish" && (
          <PublishView
            isBusy={workspace.isBusy}
            partsDirty={workspace.partsDirty}
            finalizedTournamentCount={finalizedTournamentCount}
            statisticsGeneratedAt={workspace.statisticsDraft?.data["generated-at"] ?? ""}
            statisticsIsCurrent={!!workspace.statisticsDraft && workspace.statisticsDraft["source-key"] === workspace.currentStatisticsSourceKey}
            onPublish={workspace.handlePublishStaticData}
            onSaveCloudflarePreview={workspace.handleSaveCloudflarePreview}
            onLoadCloudflarePreviewStatus={workspace.handleLoadCloudflarePreviewStatus}
            onRetryCloudflarePreview={workspace.handleRetryCloudflarePreview}
            onRepublishTournaments={workspace.handleRepublishTournamentStaticData}
          />
        )}
        </Suspense>
        </fieldset>
      </main>

      <footer className="workspace-footer">
        <span>{user.email?.split("@").at(0)}（{isSuperAdmin ? "スーパー管理者" : "管理者"}）</span>
        <span>{isStaticWorkspace ? "端末内 = 作業 / Firestore = 一時保存・認証・鍵 / Static Assets = 確定データ" : "端末内 = 大会・お知らせ作業 / Hosting = 公開データ / Firestore = 認証・選手・鍵"}</span>
      </footer>
    </div>
  );
}
