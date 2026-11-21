/** 旧大会をFirestoreに移行する前に検証する公開・暗号化データの集計結果です。 */
export interface LegacyTournamentIntegrityMetrics {
  "participant-count": number;
  "completed-match-count": number;
  "bey-entry-count": number;
  "score-total": number;
}

/** 大会全件の移行プレビューで表示する照合用の合計値です。 */
export interface LegacyMigrationTotals {
  "tournament-count": number;
  "participant-entry-count": number;
  "completed-match-count": number;
  "bey-entry-count": number;
  "score-total": number;
}

/** 月ごとの欠落を確認するための集計値です。 */
export interface LegacyMigrationMonthSummary extends LegacyMigrationTotals {
  month: string;
}
