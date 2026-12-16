/** 順序付きの編集可能大会IDと、その基準公開版。大会原本は別APIで読む。 */
export interface StaticEditableTournamentsResponse {
  revision: number;
  "tournament-ids": string[];
}
