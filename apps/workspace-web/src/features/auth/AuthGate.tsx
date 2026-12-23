import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { User } from "firebase/auth";
import type { WorkspaceAccess } from "@shared/types";
import {
  loadWorkspaceAccess,
  observeWorkspaceUser,
  signInWorkspace,
  signOutWorkspace,
} from "@workspace/lib/firebase";

interface AuthGateProps {
  children: (user: User, access: WorkspaceAccess) => ReactNode;
}

type WorkspaceSession =
  | { status: "waiting" | "signed-out" }
  | { status: "ready"; user: User; access: WorkspaceAccess };

function errorMessage(error: unknown): string {
  const errorCode = typeof error === "object" && error !== null && "code" in error
    ? String(error.code)
    : "";
  if (errorCode === "auth/too-many-requests") {
    return "しばらく時間を置いてください。";
  }
  return "認証できませんでした。";
}

/** 未認証時には用途を示さない最小限の認証画面だけを表示します。 */
export function AuthGate({ children }: AuthGateProps) {
  const [session, setSession] = useState<WorkspaceSession>({ status: "waiting" });
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSigningIn, setIsSigningIn] = useState(false);

  useEffect(() => {
    let generation = 0;
    const stop = observeWorkspaceUser((nextUser) => {
      const ownGeneration = ++generation;
      const isCurrent = () => ownGeneration === generation;
      if (!nextUser) {
        setSession({ status: "signed-out" });
        return;
      }
      setSession({ status: "waiting" });

      async function checkAccess(currentUser: User) {
        try {
          const nextAccess = await loadWorkspaceAccess(currentUser.uid);
          if (!isCurrent()) return;
          if (!nextAccess) throw new Error("管理画面の利用権限がありません。");
          setSession({ status: "ready", user: currentUser, access: nextAccess });
        } catch {
          if (!isCurrent()) return;
          setError("認証できませんでした。");
          // サインアウトの結果にかかわらず、権限を確認できない画面は表示しません。
          await signOutWorkspace().catch(() => {});
          if (isCurrent()) setSession({ status: "signed-out" });
        }
      }
      void checkAccess(nextUser);
    });
    return () => {
      generation += 1;
      stop();
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSigningIn(true);
    try {
      await signInWorkspace(userId, password);
      setPassword("");
    } catch (caughtError) {
      setError(errorMessage(caughtError));
    } finally {
      setIsSigningIn(false);
    }
  }

  if (session.status === "waiting") {
    return <main className="gate-shell"><p role="status">確認中…</p></main>;
  }
  if (session.status === "ready") {
    return <>{children(session.user, session.access)}</>;
  }

  return (
    <main className="gate-shell">
      <form className="gate-card" onSubmit={handleSubmit}>
        <h1>認証が必要です</h1>
        {!!error && <p className="gate-error" role="alert">{error}</p>}
        {/* パスワードマネージャーがログインIDとパスワードの組を識別できるようにします。 */}
        <label>
          <span>ユーザーID</span>
          <input
            id="login-id"
            name="username"
            type="text"
            autoComplete="username"
            value={userId}
            disabled={isSigningIn}
            onChange={(event) => setUserId(event.target.value)}
          />
        </label>
        <label>
          <span>パスワード</span>
          <input
            id="current-password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            disabled={isSigningIn}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <button type="submit" disabled={isSigningIn || !userId || !password}>
          {isSigningIn ? "確認中…" : "続行"}
        </button>
      </form>
    </main>
  );
}
