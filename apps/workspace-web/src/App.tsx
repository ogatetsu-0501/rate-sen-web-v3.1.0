import { AuthGate } from "@workspace/features/auth/AuthGate";
import { isWorkspaceEntryPath } from "@workspace/app/workspaceEntryPath";
import { WorkspaceShell } from "./WorkspaceShell";
import { ParallelPreview } from "@workspace/features/parallel-preview/ParallelPreview";
import { readWorkspaceConnection } from "@workspace/lib/workspaceConnection";

function NotFound() {
  return (
    <main className="not-found-shell">
      <h1>404</h1>
      <p>Page not found.</p>
    </main>
  );
}

/** 入口パスが一致しないURLでは用途を示さず404だけを返します。 */
export default function App() {
  if (!isWorkspaceEntryPath()) {
    return <NotFound />;
  }
  const connection = readWorkspaceConnection();
  // 接続先の欠落・誤設定では、旧管理画面だけでなくFirebase認証も起動しません。
  if (!connection.apiBaseUrl || connection.mode === "legacy-hosting") {
    return <NotFound />;
  }
  // 並行稼働中は編集コントローラ自体を起動しません。下書き復旧・自動保存も実行されません。
  return (
    <AuthGate>
      {(user, access) => connection.mode === "static-read-only"
        ? <ParallelPreview key={user.uid} user={user} access={access} />
        : <WorkspaceShell key={user.uid} user={user} access={access} connection={connection} />}
    </AuthGate>
  );
}
