import { requestHostingAccessToken } from "@workspace/lib/hostingPublisher";
import { useState } from "react";

interface PublishViewProps {
  isBusy: boolean;
  partsDirty: boolean;
  finalizedTournamentCount: number;
  statisticsGeneratedAt: string;
  statisticsIsCurrent: boolean;
  onPublish: (accessToken: string, onProgress: (message: string) => void) => Promise<void>;
  onSaveCloudflarePreview: (onProgress: (message: string) => void) => Promise<void>;
  onRepublishTournaments: (accessToken: string, onProgress: (message: string) => void) => Promise<void>;
}

/** 端末内の大会正データとパーツ下書きから月別静的JSONを生成し、Hosting REST APIで公開します。 */
export function PublishView({
  isBusy,
  partsDirty,
  finalizedTournamentCount,
  statisticsGeneratedAt,
  statisticsIsCurrent,
  onPublish,
  onSaveCloudflarePreview,
  onRepublishTournaments,
}: PublishViewProps) {
  const [progress, setProgress] = useState("");
  const hasConfig = !!import.meta.env.VITE_DATA_HOSTING_SITE_ID
    && !!import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID;

  async function handlePublish() {
    setProgress("公開準備中…");
    try {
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
      const accessToken = await requestHostingAccessToken();
      await onRepublishTournaments(accessToken, setProgress);
      setProgress("大会データの再生成・再公開が完了しました。");
    } catch (caughtError) {
      setProgress(caughtError instanceof Error ? caughtError.message : "大会データを再公開できませんでした。");
    }
  }

  async function handleSaveCloudflarePreview() {
    setProgress("Cloudflare検証用データを準備中…");
    try {
      await onSaveCloudflarePreview(setProgress);
    } catch (caughtError) {
      setProgress(caughtError instanceof Error ? caughtError.message : "検証用R2へ保存できませんでした。");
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
      {!!import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL && (
        <div className="editor-card publish-settings-card">
          <h3>Cloudflare移行テスト（公開しない）</h3>
          <p>
            管理者端末の確定済み大会・試合・レート・統計を、認証付きWorkerを経由して
            R2のpreview/snapshots/配下へコピーします。
            この操作ではCloudflareの公開JSONやFirebase本番サイトは変更されません。
          </p>
          <button
            className="secondary-action"
            type="button"
            disabled={isBusy || !statisticsIsCurrent || !finalizedTournamentCount}
            onClick={() => void handleSaveCloudflarePreview()}
          >
            検証用R2に確定大会を保存（非公開）
          </button>
        </div>
      )}
    </section>
  );
}
