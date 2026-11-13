import { MAX_MATCH_SCORE } from "@shared/constants";
import type {
  MonthlyTournamentEntry,
  MonthlyTournamentPrivateEntry,
  PublicTournamentIndexEntry,
} from "@shared/types";
import type {
  LegacyMigrationMonthSummary,
  LegacyMigrationTotals,
  LegacyTournamentIntegrityMetrics,
} from "./types/legacyMigrationType";

/**
 * 公開インデックス・月別公開データ・復号済みデータの対応を検証します。
 * 試合結果や採用ベイが欠けている場合は、Firestoreへ移行せず例外にします。
 */
export function verifyLegacyTournamentIntegrity(
  indexEntry: PublicTournamentIndexEntry,
  publicEntry: MonthlyTournamentEntry,
  privateEntry: MonthlyTournamentPrivateEntry,
): LegacyTournamentIntegrityMetrics {
  const tournamentId = indexEntry["tournament-id"];

  // インデックスだけが先に更新された場合など、月別データとの不一致を拒否します。
  const isSameTournament = publicEntry["tournament-name"] === indexEntry["tournament-name"]
    && publicEntry["held-on"] === indexEntry["held-on"]
    && JSON.stringify(publicEntry["participant-ids"]) === JSON.stringify(indexEntry["participant-ids"])
    && JSON.stringify(publicEntry["placement-player-ids"]) === JSON.stringify(indexEntry["top-four"]);
  if (!isSameTournament) {
    throw new Error(`大会 ${tournamentId} のインデックスと月別公開データが一致しません。`);
  }

  // 同じ選手が重複して参加したデータや、空の選手IDを拒否します。
  const participants = publicEntry["participant-ids"];
  const participantIds = new Set(participants);
  const hasInvalidParticipant = !participants.length
    || participantIds.size !== participants.length
    || participants.some((playerId) => !playerId);
  if (hasInvalidParticipant) {
    throw new Error(`大会 ${tournamentId} の参加者IDが不正です。`);
  }

  // 公開試合一覧と暗号化された得点を試合IDごとに一対一で照合します。
  const matches = publicEntry.matches;
  const scores = privateEntry.results;
  const isMatchListValid = Array.isArray(matches)
    && !!scores
    && typeof scores === "object"
    && !Array.isArray(scores);
  if (!isMatchListValid) {
    throw new Error(`大会 ${tournamentId} の試合データが不正です。`);
  }

  const seenMatchIds = new Set<string>();
  let scoreTotal = 0;
  for (const match of matches) {
    const matchId = match["match-id"];
    const hasInvalidMatchId = !matchId || seenMatchIds.has(matchId);
    const hasInvalidPlayers = !participantIds.has(match["player-1-id"])
      || !participantIds.has(match["player-2-id"])
      || match["player-1-id"] === match["player-2-id"];
    if (hasInvalidMatchId || hasInvalidPlayers) {
      throw new Error(`大会 ${tournamentId} の試合IDまたは対戦選手が不正です。`);
    }
    seenMatchIds.add(matchId);

    const result = scores[matchId];
    const isScorePair = Array.isArray(result) && result.length === 2;
    if (!isScorePair) {
      throw new Error(`大会 ${tournamentId} の試合 ${matchId} の得点が欠落しています。`);
    }
    const [first, second] = result;
    const isValidScore = Number.isInteger(first)
      && Number.isInteger(second)
      && first >= 0
      && second >= 0
      && first <= MAX_MATCH_SCORE
      && second <= MAX_MATCH_SCORE
      && first !== second;
    if (!isValidScore) {
      throw new Error(`大会 ${tournamentId} の試合 ${matchId} の得点が不正です。`);
    }
    scoreTotal += first + second;
  }

  const scoreIds = Object.keys(scores);
  const hasUnmatchedScore = scoreIds.length !== seenMatchIds.size
    || scoreIds.some((id) => !seenMatchIds.has(id));
  if (hasUnmatchedScore) {
    throw new Error(`大会 ${tournamentId} の暗号化得点に余分な試合IDがあります。`);
  }

  // 登録された採用ベイの選手IDと、パーツ一覧の形式を検査します。
  const entries = privateEntry["bey-entries"];
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
    throw new Error(`大会 ${tournamentId} の採用ベイデータが不正です。`);
  }
  let beyEntryCount = 0;
  for (const [playerId, beys] of Object.entries(entries)) {
    if (!participantIds.has(playerId) || !Array.isArray(beys)) {
      throw new Error(`大会 ${tournamentId} の採用ベイ登録先が不正です。`);
    }
    for (const bey of beys) {
      const hasInvalidParts = !bey || !Array.isArray(bey.parts)
        || bey.parts.some((partId) => typeof partId !== "string" || !partId);
      if (hasInvalidParts) {
        throw new Error(`大会 ${tournamentId} の採用ベイのパーツ情報が不正です。`);
      }
      beyEntryCount += 1;
    }
  }

  return {
    "participant-count": participants.length,
    "completed-match-count": matches.length,
    "bey-entry-count": beyEntryCount,
    "score-total": scoreTotal,
  };
}

/** 月別プレビューの合計値を生成します。空の場合も明示的に0件とします。 */
export function summarizeLegacyMigration(
  records: Array<{ month: string; metrics: LegacyTournamentIntegrityMetrics }>,
): { totals: LegacyMigrationTotals; months: LegacyMigrationMonthSummary[] } {
  const totals: LegacyMigrationTotals = {
    "tournament-count": 0,
    "participant-entry-count": 0,
    "completed-match-count": 0,
    "bey-entry-count": 0,
    "score-total": 0,
  };
  const byMonth = new Map<string, LegacyMigrationMonthSummary>();

  for (const record of records) {
    const month = byMonth.get(record.month) ?? {
      month: record.month,
      "tournament-count": 0,
      "participant-entry-count": 0,
      "completed-match-count": 0,
      "bey-entry-count": 0,
      "score-total": 0,
    };
    for (const target of [totals, month]) {
      target["tournament-count"] += 1;
      target["participant-entry-count"] += record.metrics["participant-count"];
      target["completed-match-count"] += record.metrics["completed-match-count"];
      target["bey-entry-count"] += record.metrics["bey-entry-count"];
      target["score-total"] += record.metrics["score-total"];
    }
    byMonth.set(record.month, month);
  }
  return { totals, months: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)) };
}
