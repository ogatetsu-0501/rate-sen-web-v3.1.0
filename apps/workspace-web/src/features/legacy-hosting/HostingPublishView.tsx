import { WorkspaceNotice } from "@workspace/components/WorkspaceNotice";
import { useState } from "react";
import { readWorkspaceConnection } from "@workspace/lib/workspaceConnection";
import type { HostingPublishViewProps } from "./types";

/** 旧Hosting互換モードでのみ表示する公開画面です。 */
export function HostingPublishView({
  isBusy,
  partsDirty,
  finalizedTournamentCount,
  statisticsGeneratedAt,
  statisticsIsCurrent,
  onPublish,
  onRepublishTournaments,
}: HostingPublishViewProps) {
  const [progress, setProgress] = useState("");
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

  // 現行モードで誤って描画されても旧公開ボタンは出しません。
  const isLegacyHosting = readWorkspaceConnection().mode === "legacy-hosting";
  if (!isLegacyHosting) return null;

  let statisticsStatus = "未生成";
  if (statisticsIsCurrent) statisticsStatus = `生成済み ${statisticsGeneratedAt}`;
  else if (statisticsGeneratedAt) statisticsStatus = "再生成が必要";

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
          <div><dt>統計</dt><dd>{statisticsStatus}</dd></div>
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
        {!!progress && <WorkspaceNotice kind="status" message={progress} />}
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
          大会データだけの再公開では、統計に含まれる大会名は更新されません。統計にも新しい大会名を反映するには、「統計」で再生成し、「Googleで認可して公開」で全体を公開してください。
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
    </section>
  );
}
