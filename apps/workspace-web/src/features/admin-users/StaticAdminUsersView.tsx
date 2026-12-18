import { formErrorMessage } from "@shared/formErrorMessage";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { useEffect, useMemo, useState } from "react";
import type { PlayerRecord } from "@shared/types";
import { loadCurrentAdminPlayers } from "@workspace/lib/firebase/adminUsers";
import { AdminUsersView } from "./AdminUsersView";
import type { AdminUsersViewProps } from "./types";

/** Cloudflare版だけ最新の認証原本を合成し、取得失敗時に古い認証属性へ戻りません。 */
export function StaticAdminUsersView({ currentUid, players }: AdminUsersViewProps) {
  const [attempt, setAttempt] = useState(0);
  const request = useMemo(() => ({ currentUid, players, attempt }), [currentUid, players, attempt]);
  const [result, setResult] = useState<
    | { request: typeof request; status: "ready"; players: PlayerRecord[] }
    | { request: typeof request; status: "failed"; error: string }
    | null
  >(null);
  // 古い取得結果は、新しい閲覧者・名簿・再読込の最初の描画から表示しません。
  const current = result?.request === request ? result : null;

  useEffect(() => {
    let isCancelled = false;
    setResult(null);
    void loadCurrentAdminPlayers(request.players).then(players => {
      if (!isCancelled) setResult({ request, status: "ready", players });
    }).catch((caughtError: unknown) => {
      if (!isCancelled) setResult({
        request, status: "failed", error: formErrorMessage(caughtError, "認証原本を取得できませんでした。"),
      });
    });
    return () => { isCancelled = true; };
  }, [request]);
  return (
    <div>
      <button type="button" className="secondary-action" onClick={() => setAttempt(value => value + 1)}>
        管理者候補の認証情報を再読み込み
      </button>
      {current?.status === "failed" && <WorkspaceFormError message={current.error} />}
      {current?.status === "ready" && <AdminUsersView currentUid={currentUid} players={current.players} />}
      {!current && <p role="status">現在の認証情報を取得しています…</p>}
    </div>
  );
}
