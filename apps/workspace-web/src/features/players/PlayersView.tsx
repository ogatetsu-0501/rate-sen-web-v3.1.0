import { formErrorMessage } from "@shared/formErrorMessage";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { currentTimestamp } from "@shared/date";
import type { PendingLoginCredential, PlayerRecord } from "@shared/types";
import { nextManagementId } from "@core/validation";
import type { PlayersViewProps } from "./types";
import { PlayerAuthSettings } from "./PlayerAuthSettings";
import { PlayerMasterList } from "./PlayerMasterList";
import { LegacyPlayerLoginPanel } from "./LegacyPlayerLoginPanel";
import { PlayerPublishedRatingCard } from "./PlayerPublishedRatingCard";
import { PLAYER_DELETE_ERRORS } from "./playerDraftChanges";
import { preparePlayerDraft } from "./preparePlayerDraft";
import { requestPlayerAuth } from "./playerAuthClient";

function emptyPlayer(players: PlayerRecord[], floor = 0): PlayerRecord {
  const timestamp = currentTimestamp();
  return {
    "management-id": nextManagementId(players, floor),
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
  playerIdFloor = 0,
}: PlayersViewProps) {
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const selectionVersion = useRef(0);
  const loadedIntegratedPlayer = useRef<PlayerRecord | null>(null);
  const [draft, setDraft] = useState<PlayerRecord>(() => emptyPlayer(players, playerIdFloor));
  const [createLoginAccount, setCreateLoginAccount] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [error, setError] = useState("");
  const [checkingDelete, setCheckingDelete] = useState(false);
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
      const next = emptyPlayer(players, playerIdFloor);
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
  }, [players, selectedPlayerId, pendingCredentials, integrated, playerIdFloor]);

  function selectPlayer(id: string) {
    if (id !== selectedPlayerId) setError("");
    selectionVersion.current += 1;
    setSelectedPlayerId(id);
  }

  function resetForNewPlayer() {
    selectPlayer("");
    setDraft(emptyPlayer(players, playerIdFloor));
    setCreateLoginAccount(false);
    setPassword("");
    setPasswordConfirmation("");
    setError("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Enterキーでの送信は一時保存とし、公開ボタンの明示操作だけで公開します。
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const shouldPublish = integrated && submitter instanceof HTMLButtonElement && submitter.value === "publish";
    setError("");
    const timestamp = currentTimestamp();
    const version = ++selectionVersion.current;
    try {
      const { player, credential } = preparePlayerDraft({
        draft, createLoginAccount, password, passwordConfirmation, timestamp,
      });
      await onSaveDraft(player, credential, shouldPublish);
      if (version === selectionVersion.current) setSelectedPlayerId(player["management-id"]);
    } catch (caughtError) {
      if (version !== selectionVersion.current) return;
      setError(formErrorMessage(caughtError, "下書きを保存できませんでした。"));
    }
  }

  const hasIssuedAccount = !!draft["firebase-uid"];
  const committedPlayer = committedById.get(draft["management-id"]);
  const isNewPlayer = !committedPlayer;
  const selectedPlayer = players.find((player) => {
    return player["management-id"] === draft["management-id"];
  });
  const hasTournamentHistory = protectedPlayerIds.has(draft["management-id"])
    || !!publishedRatingState?.players[draft["management-id"]]?.["last-participated-on"];
  const isEditable = !selectedPlayer || !canEditPlayer || canEditPlayer(selectedPlayer);
  const canDeletePlayer = isEditable && !hasTournamentHistory && !hasIssuedAccount && (!integrated || !!committedPlayer);
  // 選択切替直後も表示用下書きではなく、現在選択している確定選手の権限を確認します。
  const authTarget = committedById.get(selectedPlayerId);
  const canManageAuth = !!authTarget && !!canEditPlayer && canEditPlayer(authTarget);
  let deleteUnavailableReason = "";
  if (hasTournamentHistory) {
    deleteUnavailableReason = "過去大会への参加履歴があるため削除できません。";
  } else if (hasIssuedAccount) {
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
    if (!selectedPlayer || !canDeletePlayer || checkingDelete) {
      return;
    }
    if (hasTournamentHistory) {
      setError(PLAYER_DELETE_ERRORS.history);
      return;
    }
    if (hasIssuedAccount) {
      setError(PLAYER_DELETE_ERRORS.issuedAccount);
      return;
    }

    let cloudMessage = "まだFirestoreへ反映していない選手なので、端末内の下書きだけを削除します。";
    if (integrated) {
      cloudMessage = "過去大会への参加履歴とログイン登録がない場合だけ、確定マスターと公開データから削除します。削除した識別IDは再利用しません。";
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
      if (integrated && authSettings) {
        setCheckingDelete(true);
        const auth = await requestPlayerAuth(authSettings, selectedPlayer["management-id"]);
        if (version !== selectionVersion.current) return;
        if (auth.auth?.["login-id"] || auth.auth?.["firebase-uid"]) {
          setError("ログイン登録済みの選手は削除できません。");
          return;
        }
      }
      await onDeleteDraft(selectedPlayer["management-id"]);
      if (version === selectionVersion.current) resetForNewPlayer();
    } catch (caughtError) {
      if (version !== selectionVersion.current) return;
      setError(formErrorMessage(caughtError, "選手を削除できませんでした。"));
    } finally { setCheckingDelete(false); }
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
          {integrated && <p className="field-note">未参加・ログイン未登録の確定選手は削除できます。既存選手のレート対象変更は未対応です。ログイン設定は確定済み選手に対して別途行います。</p>}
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
              issuedAccount={hasIssuedAccount} createLoginAccount={createLoginAccount}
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
            <button className={integrated ? "secondary-action" : "primary-action"} type="submit" value="save" disabled={isBusy || checkingDelete}>
              {saveLabel}
            </button>
            {integrated && <button className="primary-action" type="submit" value="publish" disabled={isBusy || checkingDelete}>公開</button>}
            {!!selectedPlayer && (!integrated || !!committedPlayer) && (
              <button
                className="danger-button"
                type="button"
                disabled={isBusy || checkingDelete || !canDeletePlayer}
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
          {!!selectedPlayer && !hasTournamentHistory && hasIssuedAccount && (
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
