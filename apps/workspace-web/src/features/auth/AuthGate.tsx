import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { User } from "firebase/auth";
import {
  hasWorkspaceAccess,
  observeWorkspaceUser,
  signInWorkspace,
  signOutWorkspace,
} from "@workspace/lib/firebase";

interface AuthGateProps {
  children: (user: User) => ReactNode;
}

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
  const [user, setUser] = useState<User | null>(null);
  const [isResolved, setIsResolved] = useState(false);
  const [isCheckingAccess, setIsCheckingAccess] = useState(false);
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSigningIn, setIsSigningIn] = useState(false);

  useEffect(() => {
    return observeWorkspaceUser((nextUser) => {
      if (!nextUser) {
        setUser(null);
        setIsResolved(true);
        return;
      }
      setIsCheckingAccess(true);
      hasWorkspaceAccess(nextUser.uid)
        .then(async (hasAccess) => {
          if (!hasAccess) {
            await signOutWorkspace();
            setError("認証できませんでした。");
            setUser(null);
            return;
          }
          setUser(nextUser);
        })
        .catch(async () => {
          await signOutWorkspace();
          setError("認証できませんでした。");
          setUser(null);
        })
        .finally(() => {
          setIsCheckingAccess(false);
          setIsResolved(true);
        });
    });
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

  if (!isResolved || isCheckingAccess) {
    return <main className="gate-shell"><p role="status">確認中…</p></main>;
  }
  if (user) {
    return <>{children(user)}</>;
  }

  return (
    <main className="gate-shell">
      <form className="gate-card" onSubmit={handleSubmit}>
        <h1>認証が必要です</h1>
        {!!error && <p className="gate-error" role="alert">{error}</p>}
        <label>
          <span>ユーザーID</span>
          <input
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
