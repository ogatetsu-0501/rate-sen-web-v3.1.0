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

export interface StaticPublicationStatusCommon {
  revision: number;
  "published-revision": number;
  "updated-at": string;
  "published-draft-receipt"?: { revision: number; "draft-token": string; "draft-target-id": string };
}

/** 現行WorkerのGET /status。確定操作の応答や旧状態照会とは別契約。 */
export type StaticPublicationStatusResponse = StaticPublicationStatusCommon & (
  | { status: "published"; "publication-reserved": boolean; "error-code": "" }
  | { status: "activation-uncertain"; "publication-reserved": true; "error-code": "activation-uncertain" }
);

/** マスター公開と公開結果照合の正常応答。状態照会は別契約。 */
export interface StaticPublicationConfirmedResponse {
  revision: number;
  status: "published";
}

/** 大会確定は配信済み番号を別途返す。 */
export interface StaticTournamentCommitResponse extends StaticPublicationConfirmedResponse {
  "published-revision": number;
}

/** 独立ログイン設定の応答。公開選手・編集用選手一覧の行とは別契約。 */
export interface PlayerAuthState {
  "login-id": string;
  "firebase-uid": string;
  "is-login-enabled": boolean;
}

interface PlayerAuthResponseTarget {
  revision: number;
  "player-id": string;
}

export interface PlayerAuthReadResponse extends PlayerAuthResponseTarget {
  auth: PlayerAuthState | null;
}

export interface PlayerAuthWriteResponse extends PlayerAuthResponseTarget {
  auth: PlayerAuthState;
  changed: boolean;
}
