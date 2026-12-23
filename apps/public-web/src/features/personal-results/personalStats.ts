import { competitionRanking } from "@public/lib/competitionRanking";
import { restoreMatchRatingContributions } from "@core/glicko2";
import type { PublicDataBundle } from "../../lib/publicData";
import type {
  LoadedPersonalData,
  LoadedTournamentData,
  PersonalMatchRow,
  PersonalMatchSummary,
  PersonalOverview,
  PersonalPartUsageRow,
  PersonalRatingHistoryRow,
  PersonalRecordSummary,
  PersonalStanding,
} from "./types";

function percentage(wins: number, matches: number): number {
  return matches ? Math.round((wins / matches) * 1000) / 10 : 0;
}

function summarizeMatchCounts(matches: number, wins: number): PersonalRecordSummary {
  return { matches, wins, losses: matches - wins, "win-rate": percentage(wins, matches) };
}

/** 大会別表示と通算集計で同じ勝敗の数え方を使います。 */
export function summarizePersonalMatchRecord(rows: readonly PersonalMatchRow[]): PersonalRecordSummary {
  const wins = rows.reduce((count, row) => count + (row.isWin ? 1 : 0), 0);
  return summarizeMatchCounts(rows.length, wins);
}

type PersonalPublicMatch = LoadedTournamentData["publicData"]["matches"][number];

/** 新形式の寄与度を復元し、基準不足や不戦は旧形式の保存済みの値を使います。 */
function resolvePersonalMatchRatingChanges(
  privateData: LoadedTournamentData["privateData"],
  match: PersonalPublicMatch, playerId: string, opponentId: string, ownWon: boolean,
) {
  const basis = privateData["match-rating-basis"];
  const own = basis?.[playerId];
  const opponent = basis?.[opponentId];
  const matchId = match["match-id"];
  if (!own || !opponent || match["is-forfeit"]) {
    return privateData["rating-changes-by-match"]?.[matchId] ?? {};
  }

  const ownChanges = restoreMatchRatingContributions(own["rating-before"], own["contribution-deviation"], [{
    "match-id": matchId, "opponent-id": opponentId,
    "opponent-rating": opponent["rating-before"], "opponent-deviation": opponent["deviation-before"],
    score: ownWon ? 1 : 0,
  }]);
  const opponentChanges = restoreMatchRatingContributions(opponent["rating-before"], opponent["contribution-deviation"], [{
    "match-id": matchId, "opponent-id": playerId,
    "opponent-rating": own["rating-before"], "opponent-deviation": own["deviation-before"],
    score: ownWon ? 0 : 1,
  }]);
  // 復号原本を変更せず、表示値だけ旧形式と同じ小数第1位にします。
  return {
    [playerId]: Math.round(ownChanges[matchId] * 10) / 10,
    [opponentId]: Math.round(opponentChanges[matchId] * 10) / 10,
  };
}

function buildPersonalMatchRow(
  tournament: LoadedTournamentData, match: PersonalPublicMatch, playerId: string,
): PersonalMatchRow | undefined {
  const isPlayer1 = match["player-1-id"] === playerId;
  if (!isPlayer1 && match["player-2-id"] !== playerId) return;
  const score = tournament.privateData.results[match["match-id"]];
  if (!score) return;

  const opponentId = isPlayer1 ? match["player-2-id"] : match["player-1-id"];
  const ownScore = isPlayer1 ? score[0] : score[1];
  const opponentScore = isPlayer1 ? score[1] : score[0];
  // 同点時の寄与度は、既存計算と同じ選手2勝ちとして扱います。
  const isPlayer1Winner = score[0] > score[1];
  const isOwnWin = isPlayer1 ? isPlayer1Winner : !isPlayer1Winner;
  const changes = resolvePersonalMatchRatingChanges(tournament.privateData, match, playerId, opponentId, isOwnWin);

  return {
    tournamentId: tournament.index["tournament-id"],
    heldOn: tournament.index["held-on"],
    matchId: match["match-id"],
    matchOrder: match["match-order"],
    opponentId,
    ownScore,
    opponentScore,
    ownRatingChange: changes[playerId] ?? null,
    opponentRatingChange: changes[opponentId] ?? null,
    isWin: ownScore > opponentScore,
    phase: match.phase,
    phaseLabel: match.phase === "qualifying"
      ? `${match.group}グループ・予選`
      : match.round,
  };
}

/** 本人が参加した大会データから、本人の完了済み対戦だけを抽出します。 */
export function buildPersonalMatchRows(personalData: LoadedPersonalData): PersonalMatchRow[] {
  const rows: PersonalMatchRow[] = [];
  for (const tournament of personalData.tournaments) {
    for (const match of tournament.publicData.matches) {
      const row = buildPersonalMatchRow(tournament, match, personalData.playerId);
      if (row) rows.push(row);
    }
  }
  return rows.sort((left, right) => {
    return right.heldOn.localeCompare(left.heldOn)
      || left.matchOrder - right.matchOrder;
  });
}

const RECENT_PERSONAL_MATCH_LIMIT = 10;

function comparePersonalMatchRecency(left: PersonalMatchRow, right: PersonalMatchRow): number {
  return right.heldOn.localeCompare(left.heldOn) || right.matchOrder - left.matchOrder;
}

function addRecentPersonalMatch(recent: PersonalMatchRow[], row: PersonalMatchRow): void {
  const length = recent.length;
  const isFull = length === RECENT_PERSONAL_MATCH_LIMIT;
  if (isFull && comparePersonalMatchRecency(row, recent[length - 1]) >= 0) return;

  // 同日・同番号の行は、従来の安定ソートと同じく入力順を優先します。
  let insertAt = 0;
  if (length > 0 && comparePersonalMatchRecency(row, recent[0]) >= 0) {
    let end = length;
    insertAt = 1;
    while (insertAt < end) {
      const middle = Math.floor((insertAt + end) / 2);
      if (comparePersonalMatchRecency(row, recent[middle]) < 0) end = middle;
      else insertAt = middle + 1;
    }
  }
  if (!isFull) recent.push(row);
  for (let i = recent.length - 1; i > insertAt; i--) recent[i] = recent[i - 1];
  recent[insertAt] = row;
}

/** 通算・予選・決勝・直近10試合と得失点をまとめます。 */
export function summarizePersonalMatches(rows: PersonalMatchRow[]): PersonalMatchSummary {
  const recentRows: PersonalMatchRow[] = [];
  let wins = 0;
  let qualifyingMatches = 0;
  let qualifyingWins = 0;
  let finalMatches = 0;
  let finalWins = 0;
  let pointsFor = 0;
  let pointsAgainst = 0;
  let canKeepRecent = true;
  for (const row of rows) {
    const won = row.isWin ? 1 : 0;
    wins += won;
    pointsFor += row.ownScore;
    pointsAgainst += row.opponentScore;
    if (row.phase === "qualifying") {
      qualifyingMatches++;
      qualifyingWins += won;
    } else if (row.phase === "final") {
      finalMatches++;
      finalWins += won;
    }
    // 古い入力に非有限の試合番号が混じる場合は従来の比較順を維持します。
    if (!Number.isFinite(row.matchOrder)) canKeepRecent = false;
    if (canKeepRecent) addRecentPersonalMatch(recentRows, row);
  }

  return {
    ...summarizeMatchCounts(rows.length, wins),
    qualifying: summarizeMatchCounts(qualifyingMatches, qualifyingWins),
    final: summarizeMatchCounts(finalMatches, finalWins),
    recent: summarizePersonalMatchRecord(canKeepRecent
      ? recentRows
      : [...rows].sort(comparePersonalMatchRecency).slice(0, RECENT_PERSONAL_MATCH_LIMIT)),
    "points-for": pointsFor,
    "points-against": pointsAgainst,
    "point-difference": pointsFor - pointsAgainst,
  };
}

/** ランキング画面と同じ競技順位方式で本人の現在順位を求めます。 */
export function findPersonalStanding(
  ranking: PublicDataBundle["ranking"],
  playerId: string,
): PersonalStanding | null {
  for (const [entry, rank] of competitionRanking(ranking)) {
    if (entry["player-id"] === playerId) {
      return {
        rank,
        rating: entry.rating,
        "rating-change": entry["rating-change"],
      };
    }
  }

  return null;
}

/** 各大会終了時の本人レートと大会順位を新しい順で返します。 */
export function buildPersonalRatingHistory(
  tournaments: LoadedTournamentData[],
  playerId: string,
): PersonalRatingHistoryRow[] {
  const history: PersonalRatingHistoryRow[] = [];
  for (const tournament of tournaments) {
    const rating = tournament.publicData.ratings.find((entry) => entry["player-id"] === playerId);
    if (!rating) continue;

    const placementIndex = tournament.publicData["placement-player-ids"]?.indexOf(playerId) ?? -1;
    history.push({
      tournamentId: tournament.index["tournament-id"],
      tournamentName: tournament.index["tournament-name"],
      heldOn: tournament.index["held-on"],
      rating: rating.rating,
      ratingChange: rating["rating-change"],
      placement: placementIndex >= 0 ? placementIndex + 1 : null,
    });
  }
  // 同日の大会は入力順を保持し、レートのある行だけを並べ替える。
  return history.sort((left, right) => right.heldOn.localeCompare(left.heldOn));
}

/**
 * 既存実装は参加大会の全参加者ベイを数えていたため、
 * v5.8.0から本人の登録ベイだけを集計します。
 */
export function buildOwnPartUsage(
  tournaments: LoadedTournamentData[],
  playerId: string,
): PersonalPartUsageRow[] {
  let totalBeys = 0;
  const countByPart = new Map<string, number>();

  for (const tournament of tournaments) {
    const ownBeys = tournament.privateData["bey-entries"][playerId] ?? [];
    for (const bey of ownBeys) {
      totalBeys += 1;
      for (const partId of bey.parts) {
        countByPart.set(partId, (countByPart.get(partId) ?? 0) + 1);
      }
    }
  }

  return Array.from(countByPart, ([partId, count]) => ({
    partId,
    count,
    rate: totalBeys ? Math.round((count / totalBeys) * 1000) / 10 : 0,
  }))
    .sort((left, right) => right.count - left.count || left.partId.localeCompare(right.partId));
}

export function buildPersonalOverview(
  publicData: PublicDataBundle,
  personalData: LoadedPersonalData,
  ratingHistory: PersonalRatingHistoryRow[],
): PersonalOverview {
  const standing = findPersonalStanding(publicData.ranking, personalData.playerId);
  const historicalRatings = ratingHistory.map((row) => row.rating);
  if (standing) {
    historicalRatings.push(standing.rating);
  }

  return {
    standing,
    "peak-rating": historicalRatings.length ? Math.max(...historicalRatings) : null,
    "tournament-count": personalData.tournaments.length,
  };
}
