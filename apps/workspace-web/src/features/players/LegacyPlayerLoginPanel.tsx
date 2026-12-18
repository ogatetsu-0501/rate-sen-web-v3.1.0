import type { PlayerRecord } from "@shared/types";

interface LegacyPlayerLoginPanelProps {
  issuedAccount: boolean;
  createLoginAccount: boolean;
  loginId: string;
  loginEnabled: boolean;
  password: string;
  passwordConfirmation: string;
  sharedLoginPlayers: PlayerRecord[];
  onLoginEnabledChange: (enabled: boolean) => void;
  onLoginIdChange: (loginId: string) => void;
  onCreateLoginChange: (enabled: boolean) => void;
  onPasswordChange: (password: string) => void;
  onPasswordConfirmationChange: (password: string) => void;
}

export function LegacyPlayerLoginPanel({
  issuedAccount, createLoginAccount, loginId, loginEnabled, password, passwordConfirmation,
  sharedLoginPlayers, onLoginEnabledChange, onLoginIdChange, onCreateLoginChange,
  onPasswordChange, onPasswordConfirmationChange,
}: LegacyPlayerLoginPanelProps) {
  return (
    <section className="login-account-card" aria-labelledby="login-account-title">
      <div className="login-account-card__heading">
        <div>
          <span className="field-label" id="login-account-title">ログインアカウント</span>
          <small>Firebase UIDはAuth登録時に自動発行され、画面入力は不要です。</small>
        </div>
        {issuedAccount && <span className="status-chip">発行済み</span>}
      </div>

      {issuedAccount && (
        <label className="check-field">
          <input
            type="checkbox"
            checked={loginEnabled}
            onChange={(event) => onLoginEnabledChange(event.target.checked)}
          />
          <span>BEYRateログインを有効にする</span>
        </label>
      )}

      {!issuedAccount && (
        <label className="check-field">
          <input
            type="checkbox"
            checked={createLoginAccount}
            onChange={(event) => onCreateLoginChange(event.target.checked)}
          />
          <span>この選手にログインIDを発行する</span>
        </label>
      )}

      {(createLoginAccount || issuedAccount) && (
        <div className="form-grid login-account-fields">
          <label>
            <span>ログインID</span>
            <input
              value={loginId}
              readOnly={issuedAccount}
              autoComplete="off"
              onChange={(event) => onLoginIdChange(event.target.value)}
            />
          </label>
          {!issuedAccount && (
            <>
              <label>
                <span>初期パスワード（任意）</span>
                <input
                  type="password"
                  value={password}
                  autoComplete="new-password"
                  onChange={(event) => onPasswordChange(event.target.value)}
                />
              </label>
              <label>
                <span>初期パスワード確認</span>
                <input
                  type="password"
                  value={passwordConfirmation}
                  autoComplete="new-password"
                  onChange={(event) => onPasswordConfirmationChange(event.target.value)}
                />
              </label>
            </>
          )}
        </div>
      )}
      {!issuedAccount && createLoginAccount && (
        <p className="field-note">
          初期パスワードを空欄で保存すると、本人が公開サイトの「パスワード未設定の方はこちら」から初回設定できます。
          入力した場合もパスワードはFirestore・IndexedDB・静的JSONへ保存せず、「Firestoreに反映」までこの画面セッション内だけ保持します。
        </p>
      )}
      {!!sharedLoginPlayers.length && (
        <p className="field-note field-note--warning">
          このログインIDは
          {sharedLoginPlayers.map((player) => `「${player["player-name"]}」`).join("、")}
          と共有します。ログイン後はブレーダーネームのプルダウンで表示を切り替えられます。
        </p>
      )}
      {issuedAccount && (
        <p className="field-note">
          ログインIDは発行済みです。パスワード自体はFirebase Authenticationが管理するため、この画面では表示・保存しません。
        </p>
      )}
    </section>
  );
}
