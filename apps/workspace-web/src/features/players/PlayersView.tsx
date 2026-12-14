import { formErrorMessage } from "@workspace/lib/formErrorMessage";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { currentTimestamp } from "@shared/date";
import type { PendingLoginCredential, PlayerRecord } from "@shared/types";
import { nextManagementId, validatePlayer } from "@core/validation";
import type { PlayersViewProps } from "./types";
import { PlayerAuthSettings } from "./PlayerAuthSettings";
import { PlayerMasterList } from "./PlayerMasterList";
import { LegacyPlayerLoginPanel } from "./LegacyPlayerLoginPanel";
import { PlayerPublishedRatingCard } from "./PlayerPublishedRatingCard";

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

function isSamePlayerRecord(previous: PlayerRecord | null, next: PlayerRecord): boolean {
  if (!previous) return false;
  const keys = Object.keys({ ...previous, ...next }) as Array<keyof PlayerRecord>;
  return keys.every((key) => previous[key] === next[key]);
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
  const selectionVersion = useRef(0);
  const loadedIntegratedPlayer = useRef<PlayerRecord | null>(null);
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
      loadedIntegratedPlayer.current = null;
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
      loadedIntegratedPlayer.current = null;
      return;
    }
    const credential = pendingCredentialFor(selectedPlayerId, pendingCredentials);
    // ログイン情報の下書きがない統合画面では、一覧更新だけで選手の未保存入力を初期化しない。
    const canRetainInput = integrated && !credential;
    if (canRetainInput && isSamePlayerRecord(loadedIntegratedPlayer.current, selectedPlayer)) return;
    loadedIntegratedPlayer.current = canRetainInput ? { ...selectedPlayer } : null;
    setDraft({ ...selectedPlayer });
    setCreateLoginAccount(!!selectedPlayer["login-id"] || !!selectedPlayer["firebase-uid"]);
    setPassword(credential?.password ?? "");
    setPasswordConfirmation(credential?.password ?? "");
  }, [players, selectedPlayerId, pendingCredentials, integrated]);

  function selectPlayer(id: string) {
    selectionVersion.current += 1;
    setSelectedPlayerId(id);
  }

  function resetForNewPlayer() {
    selectPlayer("");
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
    const version = ++selectionVersion.current;
    try {
      validatePlayer(player);
      const needsNewLogin = createLoginAccount && !hasIssuedAccount;
      const hasInitialPassword = !!password || !!passwordConfirmation;
      if (needsNewLogin && hasInitialPassword && password.length < MIN_PASSWORD_LENGTH) {
        throw new Error(`パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。`);
      }
      if (needsNewLogin && hasInitialPassword && password !== passwordConfirmation) {
        throw new Error("パスワード確認が一致していません。");
      }
      await onSaveDraft(player, buildCredential(player), shouldPublish);
      if (version === selectionVersion.current) setSelectedPlayerId(player["management-id"]);
    } catch (caughtError) {
      if (version !== selectionVersion.current) return;
      setError(formErrorMessage(caughtError, "下書きを保存できませんでした。"));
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

    let cloudMessage = "まだFirestoreへ反映していない選手なので、端末内の下書きだけを削除します。";
    if (integrated) {
      cloudMessage = "削除予定をFirestoreに一時保存します。確定マスターは変更しません。";
    } else if (committedPlayer) {
      cloudMessage = "次に「Firestoreに反映」を実行すると、Firestoreのplayersからも削除されます。公開JSONは次の「公開」で更新されます。";
    }
    const confirmed = window.confirm(
      `${selectedPlayer["player-name"]}（${selectedPlayer["management-id"]}）を削除しますか？\n\n${cloudMessage}`,
    );
    if (!confirmed) {
      return;
    }

    const version = ++selectionVersion.current;
    try {
      await onDeleteDraft(selectedPlayer["management-id"]);
      if (version === selectionVersion.current) resetForNewPlayer();
    } catch (caughtError) {
      if (version !== selectionVersion.current) return;
      setError(formErrorMessage(caughtError, "選手を削除できませんでした。"));
    }
  }

  let saveLabel = "変更を端末内に保存";
  if (integrated) saveLabel = "一時保存";
  else if (isNewPlayer) saveLabel = "端末内に追加";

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
        <PlayerMasterList
          players={players} selectedPlayerId={selectedPlayerId} dirtyIdSet={dirtyIdSet}
          integrated={integrated} publishedRatingState={publishedRatingState} onSelect={selectPlayer}
        />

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
            <span>匿名で公開する</span>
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
            <span>レーティング対象にする</span>
          </label>

          <PlayerPublishedRatingCard publishedRating={publishedRating} publishedRank={publishedRank} />

          {!integrated && (
            <LegacyPlayerLoginPanel
              issuedAccount={issuedAccount} createLoginAccount={createLoginAccount}
              loginId={draft["login-id"]} loginEnabled={draft["is-login-enabled"]}
              password={password} passwordConfirmation={passwordConfirmation}
              sharedLoginPlayers={sharedLoginPlayers}
              onLoginEnabledChange={(enabled) => setDraft({ ...draft, "is-login-enabled": enabled })}
              onLoginIdChange={(loginId) => setDraft({ ...draft, "login-id": loginId })}
              onCreateLoginChange={(enabled) => {
                setCreateLoginAccount(enabled);
                if (!enabled) {
                  setDraft({ ...draft, "login-id": "" });
                  setPassword("");
                  setPasswordConfirmation("");
                }
              }}
              onPasswordChange={setPassword}
              onPasswordConfirmationChange={setPasswordConfirmation}
            />
          )}

          {<WorkspaceFormError message={error} />}
          <div className="player-editor-actions">
            <button className={integrated ? "secondary-action" : "primary-action"} type="submit" value="save" disabled={isBusy}>
              {saveLabel}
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
          {!integrated && !!selectedPlayer && hasTournamentHistory && (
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
