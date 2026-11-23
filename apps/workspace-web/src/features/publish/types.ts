import type { MatchRecord, PublicStatisticsData, RatingStateDocument, TournamentRecord } from "@shared/types";

/** 管理者端末で計算済みの大会を、検証用Workerへ渡す単位です。 */
export interface CloudflarePreviewSnapshot {
  version: 1;
  tournament: TournamentRecord;
  matches: MatchRecord[];
  "rating-state": RatingStateDocument;
  statistics: PublicStatisticsData;
}

/** 検証用R2に保存された不変オブジェクトの識別情報です。 */
export interface CloudflarePreviewSaveResult {
  id: string;
  "object-key": string;
  "tournament-id": string;
  "tournament-revision": number;
}
