import { isPlayerLoginIdFormat } from "@shared/player-login-id.mjs";
import { formErrorMessage } from "@shared/formErrorMessage";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { useState } from "react";
import { requestPlayerAuth } from "./playerAuthClient";
import type { PlayerAuthSettingsProps, PlayerAuthState } from "./types";

/** 公開用選手編集とは別のフォーム。現在の認証原本を取得してから保存します。 */
const PLAYER_AUTH_SETTINGS_LABEL = "ログイン設定";

export function PlayerAuthSettings({ context, playerId, isBusy }: PlayerAuthSettingsProps) {
  const [auth, setAuth] = useState<PlayerAuthState | null | undefined>(undefined);
  const [loginId, setLoginId] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const isLoaded = auth !== undefined;
  const isIssued = !!auth?.["firebase-uid"];
  const isLocked = isBusy || isSaving;
  const loadLabel = isLoaded ? "ログイン設定を再読み込み" : "ログイン設定を取得";

  // 現在のFirestore状態を取得し、編集基準として固定します。
  async function load() {
    setIsSaving(true);
    setAuth(undefined);
    setError("");
    setMessage("");
    try {
      const result = await requestPlayerAuth(context, playerId);
      setAuth(result.auth);
      setLoginId(result.auth?.["login-id"] ?? "");
      setEnabled(result.auth?.["is-login-enabled"] ?? true);
    } catch (caughtError) {
      setError(formErrorMessage(caughtError, "認証設定を取得できませんでした。"));
    } finally {
      setIsSaving(false);
    }
  }

  // パスワードや希望UIDは送信せず、取得済み状態と希望設定だけを送信します。
  async function save() {
    if (auth === undefined || isLocked) return;
    const normalizedLoginId = loginId.trim();
    if (!isPlayerLoginIdFormat(normalizedLoginId)) {
      setMessage("");
      setError("ログインIDの形式が不正です。");
      return;
    }
    setIsSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await requestPlayerAuth(context, playerId, {
        "player-id": playerId, "login-id": normalizedLoginId, "is-login-enabled": enabled, "expected-auth": auth,
      });
      setAuth(result.auth);
      setLoginId(result.auth?.["login-id"] ?? "");
      setEnabled(result.auth?.["is-login-enabled"] ?? true);
      setMessage(result.changed ? "ログイン設定を保存しました。公開情報の更新は不要です。" : "ログイン設定は変更されていません。");
    } catch (caughtError) {
      // 確定結果不明時は古い基準で再送せず、明示的な再読込を要求します。
      setAuth(undefined);
      setError(formErrorMessage(caughtError, "認証設定を確認できませんでした。"));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form className="editor-card" aria-label={PLAYER_AUTH_SETTINGS_LABEL} onSubmit={event => { event.preventDefault(); void save(); }}>
      <section className="login-account-card">
        <h3>{PLAYER_AUTH_SETTINGS_LABEL}</h3>
        <p className="field-note">選手ID：{playerId}。選手マスターとは独立して保存します。初回パスワードは本人が公開サイトで設定します。</p>
        <button type="button" className="secondary-action" disabled={isLocked} onClick={() => void load()}>
          {isSaving ? "処理中…" : loadLabel}
        </button>
        {isLoaded && <>
          <label>
            <span>ログインID</span>
            <input value={loginId} readOnly={isIssued} disabled={isLocked} autoComplete="off"
              onChange={event => setLoginId(event.target.value)} />
          </label>
          <label className="check-field">
            <input type="checkbox" checked={enabled} disabled={isLocked}
              onChange={event => setEnabled(event.target.checked)} />
            <span>BEYRateログインを有効にする</span>
          </label>
          <p className="field-note">{isIssued ? "発行済みアカウント" : "既存のログインIDを入力すると共有ログインに紐付きます。"}</p>
          <button type="submit" className="primary-action" disabled={isLocked}>ログイン設定を保存</button>
        </>}
        {<WorkspaceFormError message={error} />}
        {!!message && <p role="status">{message}</p>}
      </section>
    </form>
  );
}
