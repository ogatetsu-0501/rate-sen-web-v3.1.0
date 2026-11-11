import { useEffect, useState, type FormEvent } from "react";
import type { WorkspaceRole } from "@shared/types";
import {
  listAdminUsers,
  registerAdminUser,
  updateAdminUser,
  type AdminUserSummary,
} from "@workspace/lib/firebase/adminUsers";
import type { AdminUserCreateDraft, AdminUsersViewProps } from "./types";

const EMPTY_DRAFT: AdminUserCreateDraft = {
  "login-id": "",
  password: "",
  role: "admin",
};

/** スーパー管理者が管理者を発行し、個別の権限を設定する画面です。 */
export function AdminUsersView({ currentUid }: AdminUsersViewProps) {
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [draft, setDraft] = useState<AdminUserCreateDraft>(EMPTY_DRAFT);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  async function refreshUsers(): Promise<void> {
    setError("");
    try {
      setUsers(await listAdminUsers());
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "管理者一覧を取得できませんでした。");
    }
  }

  useEffect(() => {
    void refreshUsers();
  }, []);

  /** 初期パスワードはフォームで扱い、登録後はブラウザ状態から破棄します。 */
  async function handleCreate(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const loginId = draft["login-id"].trim();
    const canCreate = !!loginId && draft.password.length >= 6;
    if (!canCreate) {
      setError("ログインIDと6文字以上の初期パスワードを入力してください。");
      return;
    }
    setIsBusy(true);
    setError("");
    setStatus("");
    try {
      await registerAdminUser(loginId, draft.password, draft.role);
      setDraft(EMPTY_DRAFT);
      await refreshUsers();
      setStatus("管理者アカウントを登録しました。");
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "管理者アカウントを登録できませんでした。");
    } finally {
      setIsBusy(false);
    }
  }

  /** 自分自身のロール・有効状態は変更できないようにします。 */
  async function handleUpdate(
    user: AdminUserSummary,
    role: WorkspaceRole,
    enabled: boolean,
  ): Promise<void> {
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
      setError(caughtError instanceof Error ? caughtError.message : "管理者権限を変更できませんでした。");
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
          {users.length ? users.map((user) => {
            const isSelf = user.uid === currentUid;
            return (
              <article className="editor-card" key={user.uid}>
                <strong>{user["login-id"] || user.uid}</strong>
                <p className="field-note">{user.role === "super-admin" ? "スーパー管理者" : "管理者"}・{user.enabled ? "有効" : "停止中"}</p>
                {isSelf ? (
                  <p className="field-note">ログイン中のアカウント</p>
                ) : (
                  <div className="form-grid">
                    <label>
                      <span>権限</span>
                      <select
                        aria-label={`${user["login-id"] || user.uid}の権限`}
                        value={user.role}
                        disabled={isBusy}
                        onChange={(event) => void handleUpdate(user, event.target.value as WorkspaceRole, user.enabled)}
                      >
                        <option value="admin">管理者</option>
                        <option value="super-admin">スーパー管理者</option>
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
          }) : <p className="empty-message">管理者アカウントを確認しています。</p>}
        </div>
        <form className="editor-card" onSubmit={(event) => void handleCreate(event)}>
          <h3>管理者を追加</h3>
          <div className="form-grid">
            <label>
              <span>ログインID</span>
              <input
                value={draft["login-id"]}
                autoComplete="off"
                disabled={isBusy}
                onChange={(event) => setDraft((current) => ({ ...current, "login-id": event.target.value }))}
              />
            </label>
            <label>
              <span>初期パスワード（6文字以上）</span>
              <input
                type="password"
                autoComplete="new-password"
                value={draft.password}
                disabled={isBusy}
                onChange={(event) => setDraft((current) => ({ ...current, password: event.target.value }))}
              />
            </label>
            <label>
              <span>権限</span>
              <select
                value={draft.role}
                disabled={isBusy}
                onChange={(event) => setDraft((current) => ({ ...current, role: event.target.value as WorkspaceRole }))}
              >
                <option value="admin">管理者</option>
                <option value="super-admin">スーパー管理者</option>
              </select>
            </label>
          </div>
          <button type="submit" className="primary-action" disabled={isBusy}>
            管理者を登録
          </button>
          {!!error && <p className="form-error" role="alert">{error}</p>}
          {!!status && <p className="workspace-status" role="status">{status}</p>}
        </form>
      </div>
    </section>
  );
}
