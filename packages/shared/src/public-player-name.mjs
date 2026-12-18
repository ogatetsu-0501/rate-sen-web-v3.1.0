const ANONYMOUS_DISPLAY_PREFIX = "ユーザー";

/**
 * 公開名だけを返し、匿名設定時には実名を出力しません。
 * @param {Pick<import("./types").PlayerRecord, "is-anonymous" | "management-id" | "player-name">} player
 * @returns {string}
 */
export function publicPlayerName(player) {
  if (!player["is-anonymous"]) return player["player-name"];
  const playerId = player["management-id"];
  const numericId = Number.parseInt(playerId, 10);
  const displayId = Number.isNaN(numericId) ? playerId : String(numericId).padStart(3, "0");
  return ANONYMOUS_DISPLAY_PREFIX + displayId;
}
