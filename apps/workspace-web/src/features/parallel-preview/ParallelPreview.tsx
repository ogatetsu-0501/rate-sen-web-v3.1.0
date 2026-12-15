import { formErrorMessage } from "@shared/formErrorMessage";
import { WorkspaceNotice } from "@workspace/components/WorkspaceNotice";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { signOutWorkspace } from "@workspace/lib/firebase";
import { loadParallelPreview } from "./loadParallelPreview";
import type { ParallelPreviewProps, ParallelPreviewData } from "./types";

const ExportView = lazy(async () => {
  const module = await import("@workspace/features/export/ExportView");
  return { default: module.ExportView };
});

/** 並行稼働中は読み取り専用の接続確認画面を表示し、通常の編集画面を起動しません。 */
export function ParallelPreview({ user, access }: ParallelPreviewProps) {
  const [reload, setReload] = useState(0);
  const [showExport, setShowExport] = useState(false);
  const request = useMemo(() => ({ user, access, reload }), [user, access, reload]);
  const [result, setResult] = useState<
    | { request: typeof request; status: "ready"; snapshot: ParallelPreviewData }
    | { request: typeof request; status: "failed"; error: string }
    | null
  >(null);
  // 表示対象が変わった描画では、読込開始前でも前の表示結果を使いません。
  const current = result?.request === request ? result : null;
  const snapshot = current?.status === "ready" ? current.snapshot : null;
  const error = current?.status === "failed" ? current.error : "";
  const isLoading = current === null;

  useEffect(() => {
    let isCancelled = false;
    setResult(null);
    void loadParallelPreview({ user: request.user, access: request.access }).then(snapshot => {
      if (!isCancelled) setResult({ request, status: "ready", snapshot });
    }).catch((caughtError: unknown) => {
      if (!isCancelled) setResult({
        request, status: "failed", error: formErrorMessage(caughtError, "確定データを取得できませんでした。"),
      });
    });
    return () => { isCancelled = true; };
  }, [request]);

  // 認証解除と再読み込みだけを用意し、保存・削除・公開の操作は持ちません。
  return (
    <div className="workspace-shell">
      <header className="workspace-header">
        <strong>BEYRate 管理画面</strong>
        <div className="header-actions">
          <button type="button" disabled={isLoading} onClick={() => setReload(value => value + 1)}>再読み込み</button>
          <button type="button" onClick={() => void signOutWorkspace()}>ログアウト</button>
        </div>
      </header>
      <main className="workspace-main">
        <h1>並行稼働・閲覧専用</h1>
        <p>正式環境は従来どおり利用できます。この画面からの保存・公開・認証設定は停止しています。</p>
        {isLoading && <p role="status">確定データを読み込み中…</p>}
        {!!error && <WorkspaceNotice kind="error" message={error} />}
        {snapshot && (
          <>
            <section className="workspace-section" aria-label="確定データ">
              <h2>公開リビジョン {snapshot.revision}</h2>
              <p>選手 {snapshot.data.players.length}名 / 大会 {snapshot.data.tournaments.length}件 / 試合 {snapshot.data.tournaments.reduce((total, bundle) => total + bundle.matches.length, 0)}件</p>
              <p>パーツ {snapshot.parts.parts.length}件 / お知らせ {snapshot.data.notices.length}件 / レート履歴 {snapshot.history.checkpoints.length}件</p>
              <details>
                <summary>確定選手一覧</summary>
                <ul>{snapshot.data.players.map(player => <li key={player["management-id"]}>{player["management-id"]}：{player["player-name"]}</li>)}</ul>
              </details>
              <details>
                <summary>確定大会一覧</summary>
                <ul>{snapshot.data.tournaments.map(({ tournament, matches }) => <li key={tournament["tournament-id"]}>{tournament["held-on"]}：{tournament["tournament-name"]}（{matches.length}試合）</li>)}</ul>
              </details>
              <details>
                <summary>パーツ一覧</summary>
                <ul>{snapshot.parts.parts.map(part => <li key={part["part-id"]}>{part.name}</li>)}</ul>
              </details>
              <details>
                <summary>お知らせ一覧</summary>
                <ul>{snapshot.data.notices.map(notice => <li key={notice["notice-id"]}>{notice["published-on"]}：{notice.title}</li>)}</ul>
              </details>
            </section>
            <button type="button" className="secondary-action" onClick={() => setShowExport(value => !value)}>{showExport ? "帳票出力を閉じる" : "帳票出力"}</button>
            {showExport && <Suspense fallback={<p role="status">帳票出力を読み込み中…</p>}><ExportView players={snapshot.data.players} /></Suspense>}
          </>
        )}
      </main>
    </div>
  );
}
