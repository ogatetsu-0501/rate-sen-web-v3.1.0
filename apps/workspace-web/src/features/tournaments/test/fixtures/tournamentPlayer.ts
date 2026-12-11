import type { PlayerRecord } from "@shared/types";

/** 大会画面のテスト専用。履歴や紐付けのない合成選手を毎回作る。 */
export function tournamentPlayer(id: string, name: string, loginEnabled = false): PlayerRecord {
  return {
    "management-id": id,
    "player-name": name,
    "is-anonymous": false,
    "login-id": "",
    "firebase-uid": "",
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": loginEnabled,
    "created-at": "",
    "updated-at": "",
  };
}
