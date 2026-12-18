import type { PlayerRecord } from "@shared/types";

/** 管理画面のテスト用に、紐付けのない合成選手を毎回作る。 */
export function workspacePlayer(id: string, name: string, overrides: Partial<PlayerRecord> = {}): PlayerRecord {
  return {
    "management-id": id,
    "player-name": name,
    "is-anonymous": false,
    "login-id": "",
    "firebase-uid": "",
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": false,
    "created-at": "",
    "updated-at": "",
    ...overrides,
  };
}
