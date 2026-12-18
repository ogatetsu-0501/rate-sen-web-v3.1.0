import { WorkspaceNotice } from "@workspace/components/WorkspaceNotice";
import { WorkspaceLoadingPanel } from "@workspace/components/WorkspaceLoadingPanel";
import packageJson from "../../../package.json";
import type { User } from "firebase/auth";
import type { WorkspaceAccess } from "@shared/types";
import { canManageGlobalData } from "@shared/access";
import { useState } from "react";
import { workspaceActivePage, workspaceNavigation, workspaceScreens } from "@workspace/features/workspace-navigation/navigation";
import { workspaceDraftControls } from "@workspace/features/workspace-navigation/draftControls";
import { TournamentDraftPicker } from "@workspace/features/tournament-drafts/TournamentDraftPicker";
import { signOutWorkspace } from "@workspace/lib/firebase";
import { useWorkspaceController } from "@workspace/app/useWorkspaceController";
import type { WorkspaceEditingConnection } from "@workspace/lib/workspaceConnection";
import { WorkspaceScreens } from "@workspace/app/WorkspaceScreens";
import { workspaceHasParts, workspaceScreenInputs } from "@workspace/app/workspaceScreenInputs";

const WORKSPACE_OPERATION_LABELS = {
  discardDraft: "一時保存を破棄",
  recoverTournament: "大会の公開を再試行",
  reload: "再読み込み",
} as const;

interface WorkspaceShellProps {
  user: User;
  access?: WorkspaceAccess;
  connection: WorkspaceEditingConnection;
}

export function WorkspaceShell({ user, access, connection }: WorkspaceShellProps) {
  // 従来の単体画面テストはaccessを省略します。通常運用ではAuthGateから必ず渡します。
  const currentAccess = access ?? { uid: user.uid, role: "super-admin" as const };
  const isSuperAdmin = canManageGlobalData(currentAccess);
  const workspace = useWorkspaceController(currentAccess, connection);
  const [tournamentMode, setTournamentMode] = useState<"create" | "edit">("create");
  const { mode, apiBaseUrl: authBaseUrl } = connection;
  const isStaticWorkspace = mode !== "legacy-hosting";
  const activePage = workspaceActivePage(workspace.currentPage, isStaticWorkspace);
  const { activeDraft, canPublishMaster, canRecoverTournament, isLockedPage } =
    workspaceDraftControls(workspace.activeDraft, activePage, isStaticWorkspace, isSuperAdmin);

  if (workspace.isLoading) {
    return <WorkspaceLoadingPanel as="main" message="読み込み中…" />;
  }
  if (workspace.loadState === "reflecting") {
    return (
      <main className="workspace-loading">
        <div className="load-error-card" role="status">
          <strong>公開データの反映待ちです。</strong>
          <p>同じ公開版が揃うまで、編集と公開を停止しています。少し待って再読み込みできます。</p>
          <button className="secondary-action" type="button" disabled={workspace.isBusy} onClick={() => void workspace.refreshData()}>
            {WORKSPACE_OPERATION_LABELS.reload}
          </button>
        </div>
      </main>
    );
  }
  if (workspace.loadState === "failed" || !workspaceHasParts(workspace)) {
    return (
      <main className="workspace-loading">
        <div className="load-error-card" role="alert">
          <strong>管理データを読み込めませんでした。</strong>
          <span>{workspace.error || "データの整合性を確認できませんでした。"}</span>
          <p>データ保護のため操作・公開・自動保存を停止しています。読み込みを再試行してください。</p>
          {!!workspace.activeDraft && <button type="button" className="secondary-action" disabled={workspace.isBusy || !!workspace.activeDraft?.["is-publishing"]} onClick={() => void workspace.handleDiscardActiveDraft()}>{WORKSPACE_OPERATION_LABELS.discardDraft}</button>}
          {canPublishMaster && workspace.activeDraft?.["is-publishing"] && (
            <button type="button" className="primary-action" disabled={workspace.isBusy} onClick={() => void workspace.handlePublishMasterDraft()}>公開情報を更新（再試行）</button>
          )}
          {canRecoverTournament && (
            <button type="button" className="primary-action" disabled={workspace.isBusy} onClick={() => void workspace.handleRecoverTournamentPublication()}>{WORKSPACE_OPERATION_LABELS.recoverTournament}</button>
          )}
          <button className="secondary-action" type="button" disabled={workspace.isBusy} onClick={() => void workspace.refreshData()}>
            {WORKSPACE_OPERATION_LABELS.reload}
          </button>
        </div>
      </main>
    );
  }

  const selectedBundle = workspace.data.tournaments.find(bundle =>
    bundle.tournament["tournament-id"] === workspace.selectedTournamentId);
  const canSaveSelected = !!selectedBundle && workspace.canEditTournament(selectedBundle.tournament);
  const isIntegratedTournament = isStaticWorkspace && activePage === "tournaments";
  const isTournamentDraft = activeDraft?.["draft-kind"] === "tournament-drafts";
  // 削除予定の記事は編集フォームがなくなるため、上部から確定できるようにします。
  const isNoticeDeletion = activeDraft?.["draft-kind"] === "notice-drafts"
    && !workspace.data.notices.some(notice => notice["notice-id"] === activeDraft["target-id"]);
  const showMasterRecovery = canPublishMaster && (!!activeDraft?.["is-publishing"] || isNoticeDeletion);
  const effectiveTournamentMode = isTournamentDraft ? "edit" : tournamentMode;
  const showTournamentWorkflow = isIntegratedTournament && effectiveTournamentMode === "edit" && !!selectedBundle;
  const navigation = workspaceNavigation(isStaticWorkspace, isSuperAdmin);
  const screens = workspaceScreens(workspace.currentPage, isStaticWorkspace, isSuperAdmin, showTournamentWorkflow);
  const authRevision = workspace.data["cloudflare-preview-revision"];
  // 認証専用フォームには確定版と接続先が揃った場合だけ設定を渡します。
  const authSettings = authBaseUrl && authRevision && !activeDraft && mode === "static-active"
    ? { baseUrl: authBaseUrl, revision: authRevision, user }
    : undefined;

  // 旧画面と同じコントローラーを利用し、Cloudflare版だけタブ内で遷移します。
  function openTournament(tournamentId: string) {
    if (isStaticWorkspace) setTournamentMode("edit");
    workspace.openTournament(tournamentId);
  }

  return (
    <div className="workspace-shell">
      <header className="workspace-header">
        <div><span className="workspace-mark">W</span><strong>BEYRate Workspace {packageJson.version}</strong></div>
        <div className="header-actions">
          {isSuperAdmin && !activeDraft && (
            <button type="button" disabled={workspace.isBusy} onClick={() => void workspace.handleRestoreTerminalDataFromCloud()}>クラウドから端末復元</button>
          )}
          <button type="button" disabled={workspace.isBusy} onClick={() => void workspace.refreshData()}>{WORKSPACE_OPERATION_LABELS.reload}</button>
          <button type="button" onClick={() => void signOutWorkspace()}>ログアウト</button>
        </div>
      </header>

      <nav className={isStaticWorkspace ? "workspace-nav workspace-nav--integrated" : "workspace-nav workspace-nav--legacy"} aria-label="操作メニュー">
        {navigation.map(([page, label]) => (
          <button
            key={page}
            className={activePage === page ? "workspace-nav__button--active" : ""}
            type="button"
            onClick={() => workspace.setCurrentPage(page)}
          >
            {label}
          </button>
        ))}
      </nav>

      <main className="workspace-main">
        {!!workspace.error && <WorkspaceNotice kind="error" message={workspace.error} />}
        {!!workspace.status && <WorkspaceNotice kind="status" message={workspace.status} />}
        {!!activeDraft && <section className="editor-card">
          <p>一時保存中です。対象を確定または破棄するまで他の編集はできません。</p>
          {showMasterRecovery && <button type="button" className="primary-action" disabled={workspace.isBusy}
            onClick={() => void workspace.handlePublishMasterDraft()}>{activeDraft["is-publishing"] ? "公開を再試行" : "公開"}</button>}
          {canRecoverTournament && <button type="button" className="primary-action" disabled={workspace.isBusy}
            onClick={() => void workspace.handleRecoverTournamentPublication()}>{WORKSPACE_OPERATION_LABELS.recoverTournament}</button>}
          <button type="button" className="secondary-action" disabled={workspace.isBusy || !!workspace.activeDraft?.["is-publishing"]} onClick={() => void workspace.handleDiscardActiveDraft()}>{WORKSPACE_OPERATION_LABELS.discardDraft}</button>
        </section>}
        {isLockedPage && <p className="field-note">別のデータを編集中のため、この画面の編集操作は停止しています。</p>}
        <fieldset className="workspace-editor-fieldset" disabled={isLockedPage || canRecoverTournament || (canPublishMaster && !!activeDraft?.["is-publishing"])}>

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

        <WorkspaceScreens workspace={workspaceScreenInputs(workspace)} screens={screens}
          currentUid={currentAccess.uid} isStaticWorkspace={isStaticWorkspace} isSuperAdmin={isSuperAdmin}
          effectiveTournamentMode={effectiveTournamentMode} authSettings={authSettings}
          showTournamentPublication={showTournamentWorkflow && canSaveSelected && !canRecoverTournament}
          openTournament={openTournament} openTournamentEditing={() => setTournamentMode("edit")} />
        </fieldset>
      </main>

      <footer className="workspace-footer">
        <span>{user.email?.split("@").at(0)}（{isSuperAdmin ? "スーパー管理者" : "管理者"}）</span>
        <span>{isStaticWorkspace ? "端末内 = 作業 / Firestore = 一時保存・認証・鍵 / Static Assets = 確定データ" : "端末内 = 大会・お知らせ作業 / Hosting = 公開データ / Firestore = 認証・選手・鍵"}</span>
      </footer>
    </div>
  );
}
