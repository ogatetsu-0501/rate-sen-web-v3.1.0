import { canEditPlayer } from "@shared/access";
import type { PlayerRecord, WorkspaceAccess } from "@shared/types";
import type { PlayerDraftDeletionResult } from "./types";

export const PLAYER_DELETE_ERRORS = {
  history: "過去大会への参加履歴がある選手は削除できません。大会参加候補から外す設定で対応してください。",
  issuedAccount: "ログインアカウント発行済みの選手は削除できません。ログイン無効化で対応してください。",
} as const;

/** 入力値から所有者を上書きせず、既存レコードの作成者を維持します。 */
export function prepareOwnedPlayerDraft(access: WorkspaceAccess, current: PlayerRecord[], player: PlayerRecord) {
  const existing = current.find((candidate) => {
    return candidate["management-id"] === player["management-id"];
  });
  if (existing && !canEditPlayer(access, existing)) {
    throw new Error("この選手の編集権限がありません。");
  }
  const ownedPlayer: PlayerRecord = { ...player };
  if (existing) {
    // 旧選手は所有者未設定のまま保持し、勝手に作成者を付け替えません。
    if (!existing["created-by-uid"]) {
      delete ownedPlayer["created-by-uid"];
    } else {
      ownedPlayer["created-by-uid"] = existing["created-by-uid"];
    }
  } else {
    ownedPlayer["created-by-uid"] = access.uid;
  }
  return { existing, ownedPlayer };
}

export function applyPlayerDraftEdit(current: PlayerRecord[], ownedPlayer: PlayerRecord, hasExisting: boolean): PlayerRecord[] {
  const players = hasExisting
    ? current.map((candidate) => {
        return candidate["management-id"] === ownedPlayer["management-id"]
          ? ownedPlayer
          : candidate;
      })
    : [...current, ownedPlayer];
  players.sort((left, right) => left["management-id"].localeCompare(right["management-id"]));

  return players;
}

export function preparePlayerDraftDeletion({
  access, playerId, players, committedPlayers, protectedPlayerIds,
}: {
  access: WorkspaceAccess;
  playerId: string;
  players: PlayerRecord[];
  committedPlayers: PlayerRecord[];
  protectedPlayerIds: ReadonlySet<string>;
}): PlayerDraftDeletionResult {
  if (protectedPlayerIds.has(playerId)) return { error: PLAYER_DELETE_ERRORS.history };
  const target = players.find((player) => player["management-id"] === playerId);
  if (!target) return undefined;
  if (!canEditPlayer(access, target)) {
    throw new Error("この選手を削除する権限がありません。");
  }
  if (target["firebase-uid"]) return { error: PLAYER_DELETE_ERRORS.issuedAccount };

  const wasCommitted = committedPlayers.some((player) => {
    return player["management-id"] === playerId;
  });
  const message = wasCommitted
    ? `${target["player-name"]} を削除予定にしました。「Firestoreに反映」でクラウド側も削除されます。公開JSONは次の「公開」で更新されます。`
    : `${target["player-name"]} を端末内の下書きから削除しました。`;
  return { message };
}

export function assertCanApplyPlayerChanges(
  access: WorkspaceAccess, players: PlayerRecord[], committedPlayers: PlayerRecord[], unsyncedPlayerIds: string[],
): void {
  // 権限チェック後にだけ認証アカウントの発行やFirestore書込みを開始します。
  for (const playerId of unsyncedPlayerIds) {
    const player = players.find((candidate) => candidate["management-id"] === playerId)
      ?? committedPlayers.find((candidate) => candidate["management-id"] === playerId);
    if (player && !canEditPlayer(access, player)) {
      throw new Error(`選手 ${playerId} の編集権限がありません。`);
    }
  }
}
