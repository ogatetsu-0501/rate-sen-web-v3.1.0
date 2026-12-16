import type { PlayerRecord } from "./identity";
import type { RatingReplayHistory } from "./rating";

/** 順序付きの編集可能大会IDと、その基準公開版。大会原本は別APIで読む。 */
export interface StaticEditableTournamentsResponse {
  revision: number;
  "tournament-ids": string[];
}

/** GET /players: 他管理者の行にはこの2項目を含めない。画面用 PlayerRecord と別契約。 */
type RedactedPlayerRecord = Omit<PlayerRecord, "login-id" | "firebase-uid"> & {
  "login-id"?: never;
  "firebase-uid"?: never;
};
export interface StaticAdminPlayersResponse {
  revision: number;
  players: (PlayerRecord | RedactedPlayerRecord)[];
}

export interface StaticAdminRatingHistoryResponse {
  revision: number;
  history: RatingReplayHistory;
}

/** 公開予約の HTTP 契約。公開確定を表す応答ではない。 */
export interface StaticPublicationReserveRequest {
  "expected-revision": number;
  token: string;
}
export interface StaticPublicationReserveResponse {
  token: string;
  "expires-at": number;
}
export interface StaticPublicationReleaseResponse {
  status: "released";
}
