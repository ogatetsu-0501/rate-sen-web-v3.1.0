import { AuthGate } from "@workspace/features/auth/AuthGate";
import { isWorkspaceEntryPath } from "@workspace/lib/path";
import { WorkspaceShell } from "./WorkspaceShell";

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
  return (
    <AuthGate>
      {(user, access) => <WorkspaceShell key={user.uid} user={user} access={access} />}
    </AuthGate>
  );
}
