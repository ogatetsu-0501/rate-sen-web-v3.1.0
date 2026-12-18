import { formErrorMessage } from "@shared/formErrorMessage";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { WorkspaceNotice } from "@workspace/components/WorkspaceNotice";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { WorkspaceRole } from "@shared/types";
import {
  grantAdminRoleToPlayer,
  listAdminUsers,
  updateAdminUser,
} from "@workspace/lib/firebase/adminUsers";
import type { AdminUserCreateDraft, AdminUserSummary, AdminUsersViewProps } from "./types";

type AdminUserList =
  | { status: "loading" }
  | { status: "ready"; users: AdminUserSummary[] }
  | { status: "failed"; message: string };

const EMPTY_DRAFT: AdminUserCreateDraft = {
  "player-id": "",
  role: "admin",
};

const ADMIN_USER_LABELS = {
  admin: "管理者",
  superAdmin: "スーパー管理者",
  grant: "選手に管理者権限を付与",
  roleToGrant: "付与する権限",
} as const;

/** スーパー管理者が既存選手へ管理者権限を付与する画面です。 */
export function AdminUsersView({ currentUid, players }: AdminUsersViewProps) {
  const [userList, setUserList] = useState<AdminUserList>({ status: "loading" });
  const listGeneration = useRef(0);
  const [draft, setDraft] = useState<AdminUserCreateDraft>(EMPTY_DRAFT);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  /** 既存管理者の一覧を読み直し、権限付与済みアカウントを候補から除外します。 */
  const refreshUsers = useCallback(async (): Promise<void> => {
    const generation = ++listGeneration.current;
    setUserList({ status: "loading" });
    try {
      const users = await listAdminUsers();
      if (generation === listGeneration.current) setUserList({ status: "ready", users });
    } catch (caughtError) {
      if (generation === listGeneration.current) setUserList({
        status: "failed",
        message: formErrorMessage(caughtError, "管理者一覧を取得できませんでした。"),
      });
    }
  }, []);

  useEffect(() => {
    void refreshUsers();
    return () => { listGeneration.current += 1; };
  }, [refreshUsers]);

  /** 共有ログインIDはUIDが同一なので、管理者候補も1アカウントにつき1件表示します。 */
  const eligiblePlayers = useMemo(() => {
    if (userList.status !== "ready") return [];
    const assignedUids = new Set(userList.users.map((user) => user.uid));
    const seenUids = new Set<string>();
    return players.filter((player) => {
      const uid = player["firebase-uid"];
      const isEligible = !!uid
        && !!player["login-id"].trim()
        && !!player["is-login-enabled"]
        && !assignedUids.has(uid)
        && !seenUids.has(uid);
      if (isEligible) {
        seenUids.add(uid);
      }
      return isEligible;
    });
  }, [players, userList]);

  // 一覧表示用の紐付けだけを、元の選手順を保って一度まとめます。
  const playersByUid = useMemo(() => {
    const byUid = new Map<string, typeof players>();
    for (const player of players) {
      const uid = player["firebase-uid"];
      const linked = byUid.get(uid);
      if (linked) {
        linked.push(player);
      } else {
        byUid.set(uid, [player]);
      }
    }
    return byUid;
  }, [players]);

  const selectedPlayer = eligiblePlayers.find((player) => player["management-id"] === draft["player-id"]);

  /** 認証アカウントを新規作成せず、選手に紐づくFirebase UIDへ権限を付与します。 */
  async function handleCreate(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (isBusy || userList.status !== "ready") return;
    if (!selectedPlayer) {
      setError("ログインアカウント発行済みの選手を選択してください。");
      return;
    }

    setIsBusy(true);
    setError("");
    setStatus("");
    try {
      await grantAdminRoleToPlayer(selectedPlayer, draft.role);
      setDraft(EMPTY_DRAFT);
      await refreshUsers();
      setStatus("選択した選手のログインアカウントに管理者権限を付与しました。");
    } catch (caughtError) {
      setError(formErrorMessage(caughtError, "選手に管理者権限を付与できませんでした。"));
    } finally {
      setIsBusy(false);
    }
  }

  /** 既存管理者の役割・有効状態を変更します。紐付いた選手は変更しません。 */
  async function handleUpdate(
    user: AdminUserSummary,
    role: WorkspaceRole,
    enabled: boolean,
  ): Promise<void> {
    if (isBusy || userList.status !== "ready") return;
    if (user.uid === currentUid) {
      setError("ログイン中のスーパー管理者自身の権限は変更できません。");
      return;
    }
    setIsBusy(true);
    setError("");
    setStatus("");
    try {
      await updateAdminUser(user.uid, role, enabled);
      await refreshUsers();
      setStatus("管理者権限を更新しました。");
    } catch (caughtError) {
      setError(formErrorMessage(caughtError, "管理者権限を変更できませんでした。"));
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <section className="workspace-section" aria-labelledby="admin-users-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">ADMINISTRATORS</p>
          <h2 id="admin-users-title">管理者アカウント</h2>
        </div>
      </header>
      <div className="split-layout">
        <div className="list-panel">
          {userList.status === "loading" && <p role="status">管理者一覧を読み込み中…</p>}
          {userList.status === "failed" && (
            <>
              <WorkspaceFormError message={userList.message} />
              <button type="button" className="secondary-action" disabled={isBusy}
                onClick={() => void refreshUsers()}>管理者一覧を再読み込み</button>
            </>
          )}
          {userList.status === "ready" && (userList.users.length ? userList.users.map((user) => {
            const isSelf = user.uid === currentUid;
            const linkedPlayers = playersByUid.get(user.uid) ?? [];
            const linkedNames = linkedPlayers.map((player) => player["player-name"]).join("・");
            const displayName = linkedNames || user["login-id"] || user.uid;
            return (
              <article className="editor-card" key={user.uid}>
                <strong>{displayName}</strong>
                <p className="field-note">
                  {user["login-id"] || linkedPlayers[0]?.["login-id"] || "旧管理者アカウント"}
                  {" / "}{user.role === "super-admin" ? ADMIN_USER_LABELS.superAdmin : ADMIN_USER_LABELS.admin}
                  {" / "}{user.enabled ? "有効" : "停止中"}
                </p>
                {isSelf ? (
                  <p className="field-note">ログイン中のアカウント</p>
                ) : (
                  <div className="form-grid">
                    <label>
                      <span>権限</span>
                      <select
                        aria-label={`${displayName}の権限`}
                        value={user.role}
                        disabled={isBusy}
                        onChange={(event) => void handleUpdate(user, event.target.value as WorkspaceRole, user.enabled)}
                      >
                        <option value="admin">{ADMIN_USER_LABELS.admin}</option>
                        <option value="super-admin">{ADMIN_USER_LABELS.superAdmin}</option>
                      </select>
                    </label>
                    <label className="check-field">
                      <input
                        type="checkbox"
                        checked={user.enabled}
                        disabled={isBusy}
                        onChange={(event) => void handleUpdate(user, user.role, event.target.checked)}
                      />
                      <span>ログインを許可</span>
                    </label>
                  </div>
                )}
              </article>
            );
          }) : <p className="empty-message">管理者アカウントがありません。</p>)}
        </div>
        <form className="editor-card" onSubmit={(event) => void handleCreate(event)}>
          <h3>{ADMIN_USER_LABELS.grant}</h3>
          <p className="field-note">
            選手マスターでログインIDを発行済みの選手から選択します。
            新しいパスワードは作成しません。
          </p>
          <div className="form-grid">
            <label>
              <span>対象選手</span>
              <select
                aria-label="管理者権限を付与する選手"
                value={draft["player-id"]}
                disabled={isBusy || userList.status !== "ready"}
                onChange={(event) => setDraft((current) => ({ ...current, "player-id": event.target.value }))}
              >
                <option value="">選手を選択してください</option>
                {eligiblePlayers.map((player) => (
                  <option value={player["management-id"]} key={player["management-id"]}>
                    {player["player-name"]}（{player["management-id"]} / {player["login-id"]}）
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{ADMIN_USER_LABELS.roleToGrant}</span>
              <select
                aria-label={ADMIN_USER_LABELS.roleToGrant}
                value={draft.role}
                disabled={isBusy || userList.status !== "ready"}
                onChange={(event) => setDraft((current) => ({ ...current, role: event.target.value as WorkspaceRole }))}
              >
                <option value="admin">{ADMIN_USER_LABELS.admin}</option>
                <option value="super-admin">{ADMIN_USER_LABELS.superAdmin}</option>
              </select>
            </label>
          </div>
          {!!selectedPlayer && (
            <p className="field-note">
              ログインID：{selectedPlayer["login-id"]}
              {" / "}このIDを共有する選手全員に同じ管理者権限が適用されます。
            </p>
          )}
          {userList.status === "ready" && !eligiblePlayers.length && (
            <p className="field-note">
              追加可能な選手がいません。選手画面でログインIDを発行し、本人の初回パスワード設定を完了してください。
            </p>
          )}
          <button type="submit" className="primary-action" disabled={isBusy || userList.status !== "ready" || !selectedPlayer}>
            {ADMIN_USER_LABELS.grant}
          </button>
          {<WorkspaceFormError message={error} />}
          {!!status && <WorkspaceNotice kind="status" message={status} />}
        </form>
      </div>
    </section>
  );
}
