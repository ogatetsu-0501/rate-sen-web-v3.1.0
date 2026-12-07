import { readWorkspaceConnection } from "@workspace/app/workspaceConnection";
import { useCallback, useEffect, useState } from "react";
import type { CloudflarePreviewDeploymentStatus } from "./types";

interface PublishViewProps {
  isBusy: boolean;
  allowNewPublication?: boolean;
  partsDirty: boolean;
  finalizedTournamentCount: number;
  statisticsGeneratedAt: string;
  statisticsIsCurrent: boolean;
  onPublish: (accessToken: string, onProgress: (message: string) => void) => Promise<void>;
  onSaveCloudflarePreview: (onProgress: (message: string) => void, shouldDeploy?: boolean) => Promise<void>;
  onLoadCloudflarePreviewStatus: () => Promise<CloudflarePreviewDeploymentStatus>;
  onRetryCloudflarePreview: (revision: number, onProgress: (message: string) => void) => Promise<void>;
  onRepublishTournaments: (accessToken: string, onProgress: (message: string) => void) => Promise<void>;
}

/** 端末内の大会正データとパーツ下書きから月別静的JSONを生成し、Hosting REST APIで公開します。 */
export function PublishView({
  isBusy,
  allowNewPublication = true,
  partsDirty,
  finalizedTournamentCount,
  statisticsGeneratedAt,
  statisticsIsCurrent,
  onPublish,
  onSaveCloudflarePreview,
  onLoadCloudflarePreviewStatus,
  onRetryCloudflarePreview,
  onRepublishTournaments,
}: PublishViewProps) {
  const [progress, setProgress] = useState("");
  const [previewState, setPreviewState] = useState<CloudflarePreviewDeploymentStatus | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [isPreviewBusy, setIsPreviewBusy] = useState(false);
  const isStaticWorkspace = readWorkspaceConnection().mode !== "legacy-hosting";
  const refreshPreview = useCallback(async () => {
    setPreviewError("");
    try {
      setPreviewState(await onLoadCloudflarePreviewStatus());
    } catch (error) {
      setPreviewState(null);
      setPreviewError(error instanceof Error ? error.message : "公開状態を取得できませんでした。");
    }
  }, [onLoadCloudflarePreviewStatus]);

  // 画面を開くたびにサーバー側の状態を取得します。
  useEffect(() => {
    if (isStaticWorkspace) void refreshPreview();
  }, [isStaticWorkspace, refreshPreview, isBusy]);

  const stateLabels: Record<CloudflarePreviewDeploymentStatus["status"], string> = {
    empty: "未保存", staged: "公開待ち", publishing: "公開中",
    published: "公開済み", failed: "公開失敗", "activation-uncertain": "配信状態の再確認が必要",
  };
  const isLocked = previewState?.status === "publishing" || previewState?.status === "activation-uncertain";
  const canSave = allowNewPublication && !!previewState && !isLocked && !isBusy && !isPreviewBusy && !!finalizedTournamentCount;
  const canRetry = !!previewState && ["staged", "failed", "activation-uncertain"].includes(previewState.status)
    && !isBusy && !isPreviewBusy;
  const hasConfig = !!import.meta.env.VITE_DATA_HOSTING_SITE_ID
    && !!import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID;

  async function handlePublish() {
    setProgress("公開準備中…");
    try {
      const { requestHostingAccessToken } = await import("@workspace/features/legacy-hosting/hostingPublisher");
      const accessToken = await requestHostingAccessToken();
      await onPublish(accessToken, setProgress);
      setProgress("公開が完了しました。");
    } catch (caughtError) {
      setProgress(caughtError instanceof Error ? caughtError.message : "公開できませんでした。");
    }
  }

  async function handleRepublishTournaments() {
    setProgress("大会データの再公開準備中…");
    try {
      const { requestHostingAccessToken } = await import("@workspace/features/legacy-hosting/hostingPublisher");
      const accessToken = await requestHostingAccessToken();
      await onRepublishTournaments(accessToken, setProgress);
      setProgress("大会データの再生成・再公開が完了しました。");
    } catch (caughtError) {
      setProgress(caughtError instanceof Error ? caughtError.message : "大会データを再公開できませんでした。");
    }
  }

  async function handleSaveCloudflarePreview(shouldDeploy: boolean) {
    setIsPreviewBusy(true);
    setProgress("Cloudflare検証用データを準備中…");
    try {
      await onSaveCloudflarePreview(setProgress, shouldDeploy);
    } catch (caughtError) {
      setProgress(caughtError instanceof Error ? caughtError.message : "公開処理に失敗しました。");
    } finally {
      await refreshPreview();
      setIsPreviewBusy(false);
    }
  }

  async function handleRetryPreview() {
    if (!previewState || !canRetry) return;
    setIsPreviewBusy(true);
    try {
      await onRetryCloudflarePreview(previewState.revision, setProgress);
    } catch (caughtError) {
      setProgress(caughtError instanceof Error ? caughtError.message : "再試行に失敗しました。");
    } finally {
      await refreshPreview();
      setIsPreviewBusy(false);
    }
  }

  return (
    <section className="workspace-section" aria-labelledby="publish-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">STATIC PUBLISH</p>
          <h2 id="publish-title">公開</h2>
        </div>
        <span className="status-chip">{partsDirty ? "パーツ変更あり" : "パーツ変更なし"}</span>
      </header>

      {!isStaticWorkspace && <>
      <div className="editor-card publish-settings-card">
        <h3>静的JSONを公開</h3>
        <p>
          選手公開マスター・rating-state・大会一覧・月別大会データ・パーツマスター・お知らせ・集計済み統計をデータ専用Firebase Hostingへ公開します。
          スコアと採用ベイは月単位でまとめて暗号化し、統計は個人IDや生データを含まない集計済みJSONだけを公開します。
        </p>
        <dl className="publish-summary">
          <div><dt>確定済み大会</dt><dd>{finalizedTournamentCount}大会</dd></div>
          <div><dt>統計</dt><dd>{statisticsIsCurrent ? `生成済み ${statisticsGeneratedAt}` : statisticsGeneratedAt ? "再生成が必要" : "未生成"}</dd></div>
          <div><dt>データHosting</dt><dd>{import.meta.env.VITE_DATA_HOSTING_SITE_ID || "未設定"}</dd></div>
          <div><dt>Google OAuth</dt><dd>{import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID ? "設定済み" : "未設定"}</dd></div>
        </dl>
        {!hasConfig && (
          <p className="form-error">
            .env.local に VITE_DATA_HOSTING_SITE_ID と VITE_GOOGLE_OAUTH_CLIENT_ID を設定してください。
          </p>
        )}
        {!statisticsIsCurrent && (
          <p className="form-error">
            「統計」で現在の大会・ベイ・結果・パーツから統計データを生成してください。
          </p>
        )}
        {!!progress && <p className="workspace-status" role="status">{progress}</p>}
        <button className="primary-action" type="button" disabled={isBusy || !hasConfig || !statisticsIsCurrent} onClick={() => void handlePublish()}>
          Googleで認可して公開
        </button>
        <p className="field-note">
          Hosting書き込み用の固定トークンはブラウザへ保存しません。公開操作時だけGoogle OAuthの短時間アクセストークンを取得します。
        </p>
      </div>

      <div className="editor-card publish-settings-card">
        <h3>大会データだけ再生成・再公開</h3>
        <p>
          大会名の修正や、試合別レート変動データの追加などを公開へ反映したいときに使用します。
          現在公開中の選手・パーツ・rating-state・お知らせ・統計JSONはそのまま保持し、
          大会一覧と月別大会JSONだけを現在の端末データから再生成して差し替えます。
        </p>
        <p className="field-note">
          この操作では統計の再生成は不要です。大会名だけを修正した場合も、このボタンだけで公開へ反映できます。
        </p>
        <button
          className="secondary-action"
          type="button"
          disabled={isBusy || !hasConfig || !import.meta.env.VITE_DATA_SITE_BASE_URL}
          onClick={() => void handleRepublishTournaments()}
        >
          Googleで認可して大会データだけ再公開
        </button>
        {!import.meta.env.VITE_DATA_SITE_BASE_URL && (
          <p className="form-error">
            .env.local に VITE_DATA_SITE_BASE_URL を設定してください。
          </p>
        )}
      </div>
      </>}
      {isStaticWorkspace && (
        <div className="editor-card publish-settings-card">
          <h3>Cloudflare公開管理（検証環境）</h3>
          <p>大会・結果・ベイ登録画面からFirestoreへ一時保存できます。公開情報を更新すると最新の確定大会・レート・統計をStatic Assetsへ一括確定します。Firebase正式版には反映しません。</p>
          <dl className="publish-summary">
            <div><dt>保存済みリビジョン</dt><dd>{previewState?.revision ?? "—"}</dd></div>
            <div><dt>公開済みリビジョン</dt><dd>{previewState?.["published-revision"] ?? "—"}</dd></div>
            <div><dt>公開状態</dt><dd>{previewState ? stateLabels[previewState.status] : "未確認"}</dd></div>
          </dl>
          {!!previewError && <p className="form-error" role="alert">{previewError}</p>}
          {!!progress && <p className="workspace-status" role="status">{progress}</p>}
          {!allowNewPublication && <p className="field-note">新規公開は大会画面の「公開情報を更新」から実行してください。</p>}
          <button type="button" className="secondary-action" disabled={isPreviewBusy || isBusy} onClick={() => void refreshPreview()}>
            公開状態を確認
          </button>
          {allowNewPublication && (
            <button type="button" className="primary-action" disabled={!canSave} onClick={() => void handleSaveCloudflarePreview(true)}>
              公開情報を更新
            </button>
          )}
          {canRetry && (
            <button type="button" className="secondary-action" onClick={() => void handleRetryPreview()}>
              保存済み公開候補を配信・再試行
            </button>
          )}
          {previewState?.status === "publishing" && <p className="field-note">公開中です。状態確認を行ってください。長時間変化しない場合は運用者による確認が必要です。</p>}
        </div>
      )}
    </section>
  );
}
