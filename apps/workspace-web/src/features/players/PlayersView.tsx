import { useEffect, useMemo, useState, type FormEvent } from "react";
import { currentTimestamp } from "@shared/date";
import type { PendingLoginCredential, PlayerRecord } from "@shared/types";
import { nextManagementId, validatePlayer } from "@core/validation";
import type { PlayersViewProps } from "./types";
import { PlayerAuthSettings } from "./PlayerAuthSettings";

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
    "is-rating-participant": true,
    "is-login-enabled": true,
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
  protectedPlayerIds,
  publishedRatingState,
  isBusy,
  canEditPlayer,
  onSaveDraft,
  onDeleteDraft,
  onApply,
  integrated = false,
  authSettings,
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
  const publishedRankById = useMemo(() => {
    const entries = Object.entries(publishedRatingState?.players ?? {}).sort(
      ([leftId, leftState], [rightId, rightState]) => {
        return rightState.rating - leftState.rating || leftId.localeCompare(rightId);
      },
    );
    return new Map(entries.map(([playerId], index) => [playerId, index + 1]));
  }, [publishedRatingState]);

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
    if (!createLoginAccount || !!player["firebase-uid"] || !password) {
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
    // Enterキーでの送信は一時保存とし、公開ボタンの明示操作だけで公開します。
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const shouldPublish = integrated && submitter instanceof HTMLButtonElement && submitter.value === "publish";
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
      const hasInitialPassword = !!password || !!passwordConfirmation;
      if (needsNewLogin && hasInitialPassword && password.length < MIN_PASSWORD_LENGTH) {
        throw new Error(`パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。`);
      }
      if (needsNewLogin && hasInitialPassword && password !== passwordConfirmation) {
        throw new Error("パスワード確認が一致していません。");
      }
      await onSaveDraft(player, buildCredential(player), shouldPublish);
      setSelectedPlayerId(player["management-id"]);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "下書きを保存できませんでした。");
    }
  }

  const issuedAccount = !!draft["firebase-uid"];
  const committedPlayer = committedById.get(draft["management-id"]);
  const isNewPlayer = !committedPlayer;
  const selectedPlayer = players.find((player) => {
    return player["management-id"] === draft["management-id"];
  });
  const hasTournamentHistory = protectedPlayerIds.has(draft["management-id"]);
  const isEditable = !selectedPlayer || !canEditPlayer || canEditPlayer(selectedPlayer);
  const canDeletePlayer = isEditable && !hasTournamentHistory && !issuedAccount;
  // 選択切替直後も表示用下書きではなく、現在選択している確定選手の権限を確認します。
  const authTarget = committedById.get(selectedPlayerId);
  const canManageAuth = !!authTarget && !!canEditPlayer && canEditPlayer(authTarget);
  let deleteUnavailableReason = "";
  if (hasTournamentHistory) {
    deleteUnavailableReason = "過去大会への参加履歴があるため削除できません。";
  } else if (issuedAccount) {
    deleteUnavailableReason = "ログインアカウント発行済みのため削除できません。";
  }
  const publishedRating = publishedRatingState?.players[draft["management-id"]];
  const publishedRank = publishedRankById.get(draft["management-id"]);
  const normalizedLoginId = draft["login-id"].trim().toLowerCase();
  const sharedLoginPlayers = normalizedLoginId
    ? players.filter((player) => {
        return player["management-id"] !== draft["management-id"]
          && player["login-id"].trim().toLowerCase() === normalizedLoginId;
      })
    : [];

  async function handleDeleteDraft() {
    if (!selectedPlayer) {
      return;
    }
    if (hasTournamentHistory) {
      setError("過去大会への参加履歴がある選手は削除できません。大会参加候補から外す設定で対応してください。");
      return;
    }
    if (issuedAccount) {
      setError("ログインアカウント発行済みの選手は削除できません。ログイン無効化で対応してください。");
      return;
    }

    const cloudMessage = integrated ? "削除予定をFirestoreに一時保存します。確定マスターは変更しません。" : committedPlayer
      ? "次に「Firestoreに反映」を実行すると、Firestoreのplayersからも削除されます。公開JSONは次の「公開」で更新されます。"
      : "まだFirestoreへ反映していない選手なので、端末内の下書きだけを削除します。";
    const confirmed = window.confirm(
      `${selectedPlayer["player-name"]}（${selectedPlayer["management-id"]}）を削除しますか？\n\n${cloudMessage}`,
    );
    if (!confirmed) {
      return;
    }

    try {
      await onDeleteDraft(selectedPlayer["management-id"]);
      resetForNewPlayer();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "選手を削除できませんでした。");
    }
  }

  return (
    <section className="workspace-section" aria-labelledby="players-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">MEMBERS</p>
          <h2 id="players-title">選手マスター</h2>
        </div>
        <div className="player-master-actions">
          <span className={dirtyPlayerIds.length ? "status-chip status-chip--warning" : "status-chip"}>
            {integrated ? "確定待ち" : "Firestore未反映"} {dirtyPlayerIds.length}件
          </span>
          {!integrated && <button
            className="primary-action"
            type="button"
            disabled={isBusy || !dirtyPlayerIds.length}
            onClick={() => void onApply()}
          >
            {isBusy ? "反映中…" : "Firestoreに反映"}
          </button>}
          {integrated && <p className="field-note">削除・既存選手のレート対象変更は未対応です。ログイン設定は確定済み選手に対して別途行います。</p>}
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
                  {player["is-active"] ? " / 大会候補" : " / 大会対象外"}
                  {player["is-rating-participant"] ? " / レート公開" : " / レート対象外"}
                  {!integrated && (player["firebase-uid"]
                    ? ` / ログイン${player["is-login-enabled"] ? "有効" : "無効"}`
                    : player["login-id"] ? " / 初回パスワード設定待ち" : "")}
                  {publishedRatingState?.players[player["management-id"]]
                    ? ` / R ${publishedRatingState.players[player["management-id"]].rating.toFixed(1)}`
                    : ""}
                </small>
              </button>
            ))
          )}
        </div>

        <form className="editor-card" onSubmit={handleSubmit}>
          {!isEditable && <p className="field-note">他の管理者が登録した選手は閲覧のみ可能です。</p>}
          <fieldset disabled={!isEditable} className="workspace-ownership-fieldset">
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
            <span>公開画面では「ユーザー001」のように匿名ID表示する</span>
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
            <span>大会参加候補として有効にする</span>
          </label>
          <label className="check-field">
            <input
              type="checkbox"
              checked={draft["is-rating-participant"]}
              onChange={(event) => setDraft({
                ...draft,
                "is-rating-participant": event.target.checked,
              })}
            />
            <span>レーティング参加ユーザーとして公開する</span>
          </label>

          <section className="player-rating-card" aria-labelledby="player-rating-title">
            <div className="player-rating-card__heading">
              <div>
                <span className="field-label" id="player-rating-title">公開中レート</span>
                <small>/data/rating-state.json の現在公開されている値です。</small>
              </div>
              {!!publishedRank && <span className="status-chip">#{publishedRank}</span>}
            </div>
            {publishedRating ? (
              <dl className="player-rating-grid">
                <div><dt>Rating</dt><dd>{publishedRating.rating.toFixed(1)}</dd></div>
                <div><dt>RD</dt><dd>{publishedRating.deviation.toFixed(1)}</dd></div>
                <div><dt>Volatility</dt><dd>{publishedRating.volatility.toFixed(4)}</dd></div>
                <div><dt>欠席回数</dt><dd>{publishedRating["absence-count"]}</dd></div>
              </dl>
            ) : (
              <p className="field-note">公開中のrating-state.jsonには、この選手のレート情報がありません。</p>
            )}
          </section>

          {!integrated && <section className="login-account-card" aria-labelledby="login-account-title">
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
                  checked={draft["is-login-enabled"]}
                  onChange={(event) => setDraft({
                    ...draft,
                    "is-login-enabled": event.target.checked,
                  })}
                />
                <span>BEYRateログインを有効にする</span>
              </label>
            )}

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
                <span>この選手にログインIDを発行する</span>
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
                      <span>初期パスワード（任意）</span>
                      <input
                        type="password"
                        value={password}
                        autoComplete="new-password"
                        onChange={(event) => setPassword(event.target.value)}
                      />
                    </label>
                    <label>
                      <span>初期パスワード確認</span>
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
          </section>}

          {!!error && <p className="form-error" role="alert">{error}</p>}
          <div className="player-editor-actions">
            <button className={integrated ? "secondary-action" : "primary-action"} type="submit" value="save" disabled={isBusy}>
              {integrated ? "一時保存" : isNewPlayer ? "端末内に追加" : "変更を端末内に保存"}
            </button>
            {integrated && <button className="primary-action" type="submit" value="publish" disabled={isBusy}>公開</button>}
            {!integrated && !!selectedPlayer && (
              <button
                className="danger-button"
                type="button"
                disabled={isBusy || !canDeletePlayer}
                title={deleteUnavailableReason}
                onClick={handleDeleteDraft}
              >
                選手を削除
              </button>
            )}
          </div>
          {!!selectedPlayer && hasTournamentHistory && (
            <p className="field-note field-note--warning">
              過去大会への参加履歴があるため、この選手は削除できません。必要な場合は大会参加候補から外してください。
            </p>
          )}
          {!integrated && !!selectedPlayer && !hasTournamentHistory && issuedAccount && (
            <p className="field-note field-note--warning">
              ログインアカウント発行済みのため、この選手は削除できません。利用を止める場合は「BEYRateログインを有効にする」をOFFにしてください。
            </p>
          )}
          </fieldset>
        </form>
      </div>
      {integrated && !!authSettings && canManageAuth && (
        <PlayerAuthSettings key={selectedPlayerId + ":" + authSettings.revision} context={authSettings}
          playerId={selectedPlayerId} isBusy={isBusy} />
      )}
    </section>
  );
}
