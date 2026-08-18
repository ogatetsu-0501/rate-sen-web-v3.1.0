import { useEffect, useMemo, useState, type FormEvent } from "react";
import { currentTimestamp } from "@shared/date";
import type { PendingLoginCredential, PlayerRecord } from "@shared/types";
import { nextManagementId, validatePlayer } from "@core/validation";
import type { PlayersViewProps } from "./types";

const MIN_PASSWORD_LENGTH = 6;

function emptyPlayer(players: PlayerRecord[]): PlayerRecord {
  const timestamp = currentTimestamp();
  return {
    "management-id": nextManagementId(players),
    "player-name": "",
    "is-anonymous": false,
    "login-id": "",
    "firebase-uid": "",
    "is-active": true,
    "created-at": timestamp,
    "updated-at": timestamp,
  };
}

function pendingCredentialFor(
  playerId: string,
  credentials: PendingLoginCredential[],
): PendingLoginCredential | null {
  return credentials.find((credential) => credential["player-id"] === playerId) ?? null;
}

/**
 * 選手情報はまず端末内の下書きへ保存し、まとめてFirestoreへ反映します。
 * パスワードだけは永続保存せず、この画面セッション中のメモリにだけ保持します。
 */
export function PlayersView({
  players,
  committedPlayers,
  pendingCredentials,
  dirtyPlayerIds,
  isBusy,
  onSaveDraft,
  onApply,
}: PlayersViewProps) {
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const [draft, setDraft] = useState<PlayerRecord>(() => emptyPlayer(players));
  const [createLoginAccount, setCreateLoginAccount] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [error, setError] = useState("");
  const dirtyIdSet = useMemo(() => new Set(dirtyPlayerIds), [dirtyPlayerIds]);
  const committedById = useMemo(() => new Map(
    committedPlayers.map((player) => [player["management-id"], player]),
  ), [committedPlayers]);

  useEffect(() => {
    if (!selectedPlayerId) {
      const next = emptyPlayer(players);
      setDraft(next);
      setCreateLoginAccount(false);
      setPassword("");
      setPasswordConfirmation("");
      return;
    }
    const selectedPlayer = players.find((player) => {
      return player["management-id"] === selectedPlayerId;
    });
    if (!selectedPlayer) {
      return;
    }
    const credential = pendingCredentialFor(selectedPlayerId, pendingCredentials);
    setDraft({ ...selectedPlayer });
    setCreateLoginAccount(!!selectedPlayer["login-id"] || !!selectedPlayer["firebase-uid"]);
    setPassword(credential?.password ?? "");
    setPasswordConfirmation(credential?.password ?? "");
  }, [players, selectedPlayerId, pendingCredentials]);

  function resetForNewPlayer() {
    setSelectedPlayerId("");
    setDraft(emptyPlayer(players));
    setCreateLoginAccount(false);
    setPassword("");
    setPasswordConfirmation("");
    setError("");
  }

  function buildCredential(player: PlayerRecord): PendingLoginCredential | null {
    if (!createLoginAccount || !!player["firebase-uid"]) {
      return null;
    }
    return {
      "player-id": player["management-id"],
      "login-id": player["login-id"],
      password,
    };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const hasIssuedAccount = !!draft["firebase-uid"];
    const loginId = createLoginAccount || hasIssuedAccount
      ? draft["login-id"].trim()
      : "";
    const player: PlayerRecord = {
      ...draft,
      "player-name": draft["player-name"].trim(),
      "login-id": loginId,
      "updated-at": currentTimestamp(),
    };
    try {
      validatePlayer(player, players);
      const needsNewLogin = createLoginAccount && !hasIssuedAccount;
      if (needsNewLogin && password.length < MIN_PASSWORD_LENGTH) {
        throw new Error(`パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。`);
      }
      if (needsNewLogin && password !== passwordConfirmation) {
        throw new Error("パスワード確認が一致していません。");
      }
      onSaveDraft(player, buildCredential(player));
      setSelectedPlayerId(player["management-id"]);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "下書きを保存できませんでした。");
    }
  }

  const issuedAccount = !!draft["firebase-uid"];
  const committedPlayer = committedById.get(draft["management-id"]);
  const isNewPlayer = !committedPlayer;

  return (
    <section className="workspace-section" aria-labelledby="players-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">MEMBERS</p>
          <h2 id="players-title">選手マスター</h2>
        </div>
        <div className="player-master-actions">
          <span className={dirtyPlayerIds.length ? "status-chip status-chip--warning" : "status-chip"}>
            Firestore未反映 {dirtyPlayerIds.length}件
          </span>
          <button
            className="primary-action"
            type="button"
            disabled={isBusy || !dirtyPlayerIds.length}
            onClick={() => void onApply()}
          >
            {isBusy ? "反映中…" : "Firestoreに反映"}
          </button>
          <button className="secondary-action" type="button" onClick={resetForNewPlayer}>
            新規追加
          </button>
        </div>
      </header>

      <div className="split-layout">
        <div className="list-panel">
          {!players.length ? (
            <p className="empty-message">選手はまだ登録されていません。</p>
          ) : (
            players.map((player) => (
              <button
                className={
                  player["management-id"] === selectedPlayerId
                    ? "record-button record-button--selected"
                    : "record-button"
                }
                type="button"
                key={player["management-id"]}
                onClick={() => setSelectedPlayerId(player["management-id"])}
              >
                <span>
                  {player["management-id"]}
                  {dirtyIdSet.has(player["management-id"]) ? " ●" : ""}
                </span>
                <strong>{player["player-name"]}</strong>
                <small>
                  {player["is-anonymous"] ? "匿名公開" : "通常公開"}
                  {player["is-active"] ? " / 有効" : " / 無効"}
                  {player["firebase-uid"] ? " / ログイン発行済" : ""}
                </small>
              </button>
            ))
          )}
        </div>

        <form className="editor-card" onSubmit={handleSubmit}>
          <div className="form-grid">
            <label>
              <span>識別ID</span>
              <input value={draft["management-id"]} readOnly />
            </label>
            <label>
              <span>ユーザー名</span>
              <input
                value={draft["player-name"]}
                onChange={(event) => setDraft({
                  ...draft,
                  "player-name": event.target.value,
                })}
              />
            </label>
          </div>

          <label className="check-field">
            <input
              type="checkbox"
              checked={draft["is-anonymous"]}
              onChange={(event) => setDraft({
                ...draft,
                "is-anonymous": event.target.checked,
              })}
            />
            <span>公開画面では「匿名」と表示する</span>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={draft["is-active"]}
              onChange={(event) => setDraft({
                ...draft,
                "is-active": event.target.checked,
              })}
            />
            <span>大会参加候補・ログイン権限を有効にする</span>
          </label>

          <section className="login-account-card" aria-labelledby="login-account-title">
            <div className="login-account-card__heading">
              <div>
                <span className="field-label" id="login-account-title">ログインアカウント</span>
                <small>Firebase UIDはAuth登録時に自動発行され、画面入力は不要です。</small>
              </div>
              {issuedAccount && <span className="status-chip">発行済み</span>}
            </div>

            {!issuedAccount && (
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={createLoginAccount}
                  onChange={(event) => {
                    setCreateLoginAccount(event.target.checked);
                    if (!event.target.checked) {
                      setDraft({ ...draft, "login-id": "" });
                      setPassword("");
                      setPasswordConfirmation("");
                    }
                  }}
                />
                <span>この選手にログインIDとパスワードを発行する</span>
              </label>
            )}

            {(createLoginAccount || issuedAccount) && (
              <div className="form-grid login-account-fields">
                <label>
                  <span>ログインID</span>
                  <input
                    value={draft["login-id"]}
                    readOnly={issuedAccount}
                    autoComplete="off"
                    onChange={(event) => setDraft({
                      ...draft,
                      "login-id": event.target.value,
                    })}
                  />
                </label>
                {!issuedAccount && (
                  <>
                    <label>
                      <span>パスワード</span>
                      <input
                        type="password"
                        value={password}
                        autoComplete="new-password"
                        onChange={(event) => setPassword(event.target.value)}
                      />
                    </label>
                    <label>
                      <span>パスワード確認</span>
                      <input
                        type="password"
                        value={passwordConfirmation}
                        autoComplete="new-password"
                        onChange={(event) => setPasswordConfirmation(event.target.value)}
                      />
                    </label>
                  </>
                )}
              </div>
            )}
            {!issuedAccount && createLoginAccount && (
              <p className="field-note">
                パスワードはFirestore・IndexedDB・静的JSONへ保存しません。「Firestoreに反映」までこの画面セッション内だけ保持します。
              </p>
            )}
            {issuedAccount && (
              <p className="field-note">
                ログインIDは発行済みです。パスワード自体はFirebase Authenticationが管理するため、この画面では表示・保存しません。
              </p>
            )}
          </section>

          {!!error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-action" type="submit" disabled={isBusy}>
            {isNewPlayer ? "端末内に追加" : "変更を端末内に保存"}
          </button>
        </form>
      </div>
    </section>
  );
}
