import { requestHostingAccessToken } from "@workspace/lib/hostingPublisher";
import {
  applyLegacyTournamentMigrationFromCloud,
  previewLegacyTournamentMigrationFromCloud,
  recoverTournamentPublicationFromCloud,
  type LegacyMigrationPreview,
} from "@workspace/lib/firebase/tournamentPublication";
import { useState } from "react";

interface PublishViewProps {
  isBusy: boolean;
  publicationEnabled: boolean;
  partsDirty: boolean;
  finalizedTournamentCount: number;
  statisticsGeneratedAt: string;
  statisticsIsCurrent: boolean;
  onPublish: (accessToken: string, onProgress: (message: string) => void) => Promise<void>;
  onRepublishTournaments: (accessToken: string, onProgress: (message: string) => void) => Promise<void>;
}

/** 端末内の大会正データとパーツ下書きから月別静的JSONを生成し、Hosting REST APIで公開します。 */
export function PublishView({
  isBusy,
  publicationEnabled,
  partsDirty,
  finalizedTournamentCount,
  statisticsGeneratedAt,
  statisticsIsCurrent,
  onPublish,
  onRepublishTournaments,
}: PublishViewProps) {
  const [progress, setProgress] = useState("");
  const [operationId, setOperationId] = useState("");
  const [isRecovering, setIsRecovering] = useState(false);
  const [migrationPreview, setMigrationPreview] = useState<LegacyMigrationPreview | null>(null);
  const [isMigrating, setIsMigrating] = useState(false);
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

  /** 公開バージョンの照合に成功した場合だけサーバーが公開ロックを解除します。 */
  async function handleRecoverPublication() {
    const shouldRecover = window.confirm(
      "Hostingの公開中Versionと操作IDを照合し、一致する場合だけ管理DBの公開記録を確定します。実行しますか？",
    );
    if (!shouldRecover) {
      return;
    }
    setIsRecovering(true);
    setProgress("公開中断時のHosting Versionを照合しています…");
    try {
      const response = await recoverTournamentPublicationFromCloud(operationId.trim());
      setProgress(response.recovered
        ? `公開記録を復旧しました（Version: ${response["hosting-version"]}）。`
        : "公開記録の復旧は完了しませんでした。");
      if (response.recovered) {
        setOperationId("");
      }
    } catch (caughtError) {
      setProgress(caughtError instanceof Error ? caughtError.message : "公開状態を照合できませんでした。");
    } finally {
      setIsRecovering(false);
    }
  }

  /** 読み取り専用で旧公開大会の件数・試合・採用ベイの一致を確認します。 */
  async function handlePreviewMigration() {
    setIsMigrating(true);
    setMigrationPreview(null);
    setProgress("旧大会データを検証しています…");
    try {
      const preview = await previewLegacyTournamentMigrationFromCloud();
      setMigrationPreview(preview);
      setProgress("プレビューの検証が完了しました。公開データは変更していません。");
    } catch (caughtError) {
      setProgress(caughtError instanceof Error ? caughtError.message : "移行プレビューに失敗しました。");
    } finally {
      setIsMigrating(false);
    }
  }

  /** 件数を表示して最終承認を求め、承認後にだけ移行を実行します。 */
  async function handleApplyMigration() {
    if (!migrationPreview) {
      return;
    }
    const shouldMigrate = window.confirm(
      `旧公開大会${migrationPreview["tournament-count"]}件をFirestoreに移行します。\n`
      + `試合${migrationPreview.totals["completed-match-count"]}件、採用ベイ${migrationPreview.totals["bey-entry-count"]}件を照合済みです。\n`
      + "既存データの不一致があれば移行を拒否します。続けますか？",
    );
    if (!shouldMigrate) {
      return;
    }
    setIsMigrating(true);
    setProgress("旧大会をFirestoreに移行し、全大会を再照合しています…");
    try {
      const result = await applyLegacyTournamentMigrationFromCloud(migrationPreview);
      setProgress(result["migration-complete"]
        ? `旧公開大会${result["tournament-count"]}件のFirestore移行が完了しました。公開切替は行っていません。`
        : "移行完了を確認できませんでした。");
      setMigrationPreview(null);
    } catch (caughtError) {
      setMigrationPreview(null);
      setProgress(caughtError instanceof Error ? caughtError.message : "移行が失敗しました。再プレビューが必要です。");
    } finally {
      setIsMigrating(false);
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

      {publicationEnabled ? (
        <div className="editor-card publish-settings-card">
          <h3>大会別公開・障害復旧</h3>
          <p>大会の公開は各大会の「公開情報を更新」で実行してください。旧方式のブラウザ直接公開は停止しています。</p>
          <p>公開失敗時に表示された操作IDを入力すると、現在のHosting Versionとの一致をサーバーで確認します。不一致ならロックを解除しません。</p>
          <label htmlFor="publication-operation-id">公開操作ID</label>
          <input
            id="publication-operation-id"
            type="text"
            value={operationId}
            onChange={(event) => setOperationId(event.target.value)}
            placeholder="操作ID（UUID）"
            disabled={isBusy || isRecovering}
          />
          <button
            className="secondary-action"
            type="button"
            disabled={isBusy || isRecovering || !operationId.trim()}
            onClick={() => void handleRecoverPublication()}
          >
            公開中断を照合して復旧
          </button>
          {!!progress && <p className="workspace-status" role="status">{progress}</p>}
          <section aria-labelledby="migration-title">
            <h3 id="migration-title">旧公開大会のFirestore移行</h3>
            <p>旧大会の件数・試合・得点・採用ベイを照合してから移行します。プレビューだけではFirestoreに書き込みません。</p>
            <button
              className="secondary-action"
              type="button"
              disabled={isBusy || isRecovering || isMigrating}
              onClick={() => void handlePreviewMigration()}
            >
              旧大会の移行プレビュー
            </button>
            {!!migrationPreview && (
              <div>
                <p role="status">
                  対象: {migrationPreview["tournament-count"]}大会、
                  参加延べ{migrationPreview.totals["participant-entry-count"]}人、
                  試合{migrationPreview.totals["completed-match-count"]}件、
                  採用ベイ{migrationPreview.totals["bey-entry-count"]}件、
                  得点合計{migrationPreview.totals["score-total"]}
                </p>
                <p>既存Firestore記録: {migrationPreview["existing-record-count"]}件</p>
                <p>照合ハッシュ: <code>{migrationPreview["legacy-index-hash"]}</code></p>
                <ul>
                  {migrationPreview["month-summaries"].map((month) => (
                    <li key={month.month}>
                      {month.month}: {month["tournament-count"]}大会、
                      {month["completed-match-count"]}試合、
                      {month["bey-entry-count"]}ベイ
                    </li>
                  ))}
                </ul>
                <button
                  className="primary-action"
                  type="button"
                  disabled={isBusy || isRecovering || isMigrating}
                  onClick={() => void handleApplyMigration()}
                >
                  照合結果を承認してFirestoreへ移行
                </button>
              </div>
            )}
          </section>
        </div>
      ) : (
        <>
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
        </>
      )}
    </section>
  );
}
