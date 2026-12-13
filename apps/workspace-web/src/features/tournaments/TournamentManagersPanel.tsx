import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import type { AdminUserSummary } from "@workspace/features/admin-users/types";

interface TournamentManagersPanelProps {
  createdByUid: string | undefined;
  adminUsers: AdminUserSummary[];
  adminUsersError: string;
  editOwnerUid: string;
  editManagerUids: string[];
  isBusy: boolean;
  onOwnerChange: (uid: string) => void;
  onManagerChange: (uid: string, checked: boolean) => void;
  onSave: () => Promise<void>;
}

export function TournamentManagersPanel({
  createdByUid, adminUsers, adminUsersError, editOwnerUid, editManagerUids, isBusy,
  onOwnerChange, onManagerChange, onSave,
}: TournamentManagersPanelProps) {
  return (
    <section className="editor-card" aria-label="大会の管理者設定">
      <h4>大会の管理者設定</h4>
      <p className="field-note">
        実際の登録者は履歴として保持します。主担当を変更した場合、以前の主担当は
        共同管理者に追加しない限り編集できなくなります。
      </p>
      <p className="field-note">登録者UID：{createdByUid || "旧大会（記録なし）"}</p>
      {<WorkspaceFormError message={adminUsersError} />}
      <div className="form-grid">
        <label>
          <span>主担当の管理者</span>
          <select
            aria-label="主担当の管理者"
            value={editOwnerUid}
            onChange={(event) => onOwnerChange(event.target.value)}
          >
            <option value="">未設定</option>
            {adminUsers.filter((user) => user.enabled).map((user) => (
              <option key={user.uid} value={user.uid}>
                {user["login-id"] || user.uid}（{user.role === "super-admin" ? "スーパー管理者" : "管理者"}）
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="participant-fieldset">
        <legend>共同管理者（複数選択可）</legend>
        <div className="participant-grid">
          {adminUsers.filter((user) => user.enabled && user.uid !== editOwnerUid).map((user) => (
            <label key={user.uid} className="participant-check">
              <input
                type="checkbox"
                checked={editManagerUids.includes(user.uid)}
                onChange={(event) => onManagerChange(user.uid, event.target.checked)}
              />
              <span>{user["login-id"] || user.uid}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <button
        type="button"
        className="secondary-action"
        disabled={isBusy || !!adminUsersError || !adminUsers.length || !editOwnerUid}
        onClick={() => void onSave()}
      >
        主担当・共同管理者を保存
      </button>
    </section>
  );
}
