import type { PlayerRecord } from "@shared/types";

function playerSyncKey(player: PlayerRecord): string {
  return JSON.stringify({
    "management-id": player["management-id"],
    "created-by-uid": player["created-by-uid"],
    "player-name": player["player-name"],
    "is-anonymous": player["is-anonymous"],
    "login-id": player["login-id"],
    "firebase-uid": player["firebase-uid"],
    "is-active": player["is-active"],
    "is-rating-participant": player["is-rating-participant"],
    "is-login-enabled": player["is-login-enabled"],
    "created-at": player["created-at"],
  });
}

export function dirtyPlayerIds(
  players: PlayerRecord[],
  committedPlayers: PlayerRecord[],
): string[] {
  const committedById = new Map(
    committedPlayers.map((player) => [player["management-id"], player]),
  );
  const currentPlayerIds = new Set(players.map((player) => player["management-id"]));
  const changedIds = players
    .filter((player) => {
      const committed = committedById.get(player["management-id"]);
      return !committed || playerSyncKey(player) !== playerSyncKey(committed);
    })
    .map((player) => player["management-id"]);
  const deletedIds = committedPlayers
    .filter((player) => !currentPlayerIds.has(player["management-id"]))
    .map((player) => player["management-id"]);

  return [...new Set([...changedIds, ...deletedIds])].sort();
}

export function mergeCommittedAuthFields(
  draftPlayers: PlayerRecord[],
  committedPlayers: PlayerRecord[],
): PlayerRecord[] {
  const committedById = new Map(
    committedPlayers.map((player) => [player["management-id"], player]),
  );
  const merged = draftPlayers.map((player) => {
    const committed = committedById.get(player["management-id"]);
    if (!committed) {
      return {
        ...player,
        "is-rating-participant": player["is-rating-participant"] !== false,
        "is-login-enabled": player["is-login-enabled"] !== false,
      };
    }
    const mergedPlayer: PlayerRecord = {
      ...player,
      "firebase-uid": committed["firebase-uid"] || player["firebase-uid"],
      "is-rating-participant": player["is-rating-participant"] !== false,
      "is-login-enabled": player["is-login-enabled"] ?? committed["is-login-enabled"],
    };
    // 公開前の下書きから作成者を勝手に変えず、Firestoreの確定済み所有者を優先します。
    if (committed["created-by-uid"]) {
      mergedPlayer["created-by-uid"] = committed["created-by-uid"];
    } else {
      delete mergedPlayer["created-by-uid"];
    }
    return mergedPlayer;
  });
  const draftIds = new Set(merged.map((player) => player["management-id"]));
  for (const committed of committedPlayers) {
    if (!draftIds.has(committed["management-id"])) {
      merged.push(committed);
    }
  }
  return merged.sort((left, right) => {
    return left["management-id"].localeCompare(right["management-id"]);
  });
}
