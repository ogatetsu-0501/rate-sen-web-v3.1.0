import type { PlayerRecord } from "@shared/types";

export function player(id: string, name: string, firebaseUid = ""): PlayerRecord {
  return {
    "management-id": id,
    "player-name": name,
    "is-anonymous": false,
    "login-id": "shared-login",
    "firebase-uid": firebaseUid,
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": true,
    "created-at": "2026-10-15T00:00:00.000Z",
    "updated-at": "2026-10-15T00:00:00.000Z",
  };
}
