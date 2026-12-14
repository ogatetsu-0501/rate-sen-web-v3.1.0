import { formErrorMessage } from "@workspace/lib/formErrorMessage";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { useEffect, useState } from "react";
import type { PlayerRecord } from "@shared/types";
import { loadCurrentAdminPlayers } from "@workspace/lib/firebase/adminUsers";
import { AdminUsersView } from "./AdminUsersView";
import type { AdminUsersViewProps } from "./types";

/** Cloudflare版だけ最新の認証原本を合成し、取得失敗時に古い認証属性へ戻りません。 */
export function StaticAdminUsersView({ currentUid, players }: AdminUsersViewProps) {
  const [loaded, setLoaded] = useState<{ source: PlayerRecord[]; players: PlayerRecord[] }>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoaded(undefined);
    setError("");
    void loadCurrentAdminPlayers(players).then(result => {
      if (!cancelled) setLoaded({ source: players, players: result });
    }).catch((caughtError: unknown) => {
      if (!cancelled) setError(formErrorMessage(caughtError, "認証原本を取得できませんでした。"));
    });
    return () => { cancelled = true; };
  }, [players, attempt]);

  const canShow = loaded?.source === players;
  return (
    <div>
      <button type="button" className="secondary-action" onClick={() => {
        setLoaded(undefined);
        setAttempt(value => value + 1);
      }}>管理者候補の認証情報を再読み込み</button>
      {<WorkspaceFormError message={error} />}
      {canShow && loaded ? <AdminUsersView currentUid={currentUid} players={loaded.players} />
        : !error && <p role="status">現在の認証情報を取得しています…</p>}
    </div>
  );
}
