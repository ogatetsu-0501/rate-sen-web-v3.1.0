import { AuthGate } from "@workspace/features/auth/AuthGate";
import { isWorkspaceEntryPath } from "@workspace/lib/path";
import { WorkspaceShell } from "./WorkspaceShell";
import { ParallelPreview } from "@workspace/features/parallel-preview/ParallelPreview";
import { isParallelStaticPreview } from "@shared/staticPreview";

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
  // 並行稼働中は編集コントローラ自体を起動しません。下書き復旧・自動保存も実行されません。
  const isReadOnly = isParallelStaticPreview(import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL, import.meta.env.VITE_STATIC_PLAYER_AUTH_ENABLED);
  return (
    <AuthGate>
      {(user, access) => isReadOnly
        ? <ParallelPreview key={user.uid} user={user} access={access} />
        : <WorkspaceShell key={user.uid} user={user} access={access} />}
    </AuthGate>
  );
}
