import type { PartsData } from "@shared/types";
import {
  BEY_FEATURE_LABELS,
  buildDeckFeatures,
} from "@public/lib/beyFeatures";
import type {
  PersonalAnalyticsData,
  PersonalAnalyticsFeatureType,
  PersonalAnalyticsFilters,
  PersonalAnalyticsMatch,
  PersonalAnalyticsSummary,
  PersonalFeatureTrend,
  PersonalOpponentMeeting,
  PersonalOpponentSummary,
} from "./types/personalAnalyticsType";

export const PERSONAL_ANALYTICS_FEATURE_LABELS: Record<PersonalAnalyticsFeatureType, string> = BEY_FEATURE_LABELS;

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

function percentage(wins: number, matches: number): number {
  return matches ? roundOne((wins / matches) * 100) : 0;
}

export function buildPersonalAnalyticsMatches(
  personalData: PersonalAnalyticsData,
): PersonalAnalyticsMatch[] {
  const matches: PersonalAnalyticsMatch[] = [];

  for (const tournament of personalData.tournaments) {
    const ratingsByPlayer = new Map<string, (typeof tournament.publicData.ratings)[number]>();
    for (const rating of tournament.publicData.ratings) {
      const id = rating["player-id"];
      if (!ratingsByPlayer.has(id)) ratingsByPlayer.set(id, rating);
    }
    for (const match of tournament.publicData.matches) {
      const isPlayer1 = match["player-1-id"] === personalData.playerId;
      const isPlayer2 = match["player-2-id"] === personalData.playerId;
      if ((!isPlayer1 && !isPlayer2) || match["is-forfeit"]) {
        continue;
      }

      const score = tournament.privateData.results[match["match-id"]];
      if (!score) {
        continue;
      }

      const opponentId = isPlayer1 ? match["player-2-id"] : match["player-1-id"];
      const rating = ratingsByPlayer.get(opponentId);
      const ownScore = isPlayer1 ? score[0] : score[1];
      const opponentScore = isPlayer1 ? score[1] : score[0];

      matches.push({
        tournamentId: tournament.index["tournament-id"],
        tournamentName: tournament.index["tournament-name"],
        heldOn: tournament.index["held-on"],
        matchId: match["match-id"],
        matchOrder: match["match-order"],
        opponentId,
        ownScore,
        opponentScore,
        isWin: ownScore > opponentScore,
        phase: match.phase,
        opponentStartRating: rating ? roundOne(rating.rating - rating["rating-change"]) : null,
        ownBeys: tournament.privateData["bey-entries"][personalData.playerId] ?? [],
        opponentBeys: tournament.privateData["bey-entries"][opponentId] ?? [],
      });
    }
  }

  return matches.sort((left, right) => {
    return right.heldOn.localeCompare(left.heldOn)
      || right.matchOrder - left.matchOrder;
  });
}

export const PERSONAL_ANALYTICS_RATING_BOUNDARIES = {
  lowerBandStart: 1400,
  middleBandStart: 1500,
  upperBandStart: 1600,
  highestBandStart: 1700,
} as const;

function matchesRatingPreset(
  row: PersonalAnalyticsMatch,
  filters: PersonalAnalyticsFilters,
): boolean {
  const rating = row.opponentStartRating;

  if (filters.ratingPreset === "all") {
    return true;
  }
  if (filters.ratingPreset === "unrated") {
    return rating === null;
  }
  if (rating === null) {
    return false;
  }
  if (filters.ratingPreset === "under-1400") {
    return rating < PERSONAL_ANALYTICS_RATING_BOUNDARIES.lowerBandStart;
  }
  if (filters.ratingPreset === "1400-1499") {
    return rating >= PERSONAL_ANALYTICS_RATING_BOUNDARIES.lowerBandStart && rating < PERSONAL_ANALYTICS_RATING_BOUNDARIES.middleBandStart;
  }
  if (filters.ratingPreset === "1500-1599") {
    return rating >= PERSONAL_ANALYTICS_RATING_BOUNDARIES.middleBandStart && rating < PERSONAL_ANALYTICS_RATING_BOUNDARIES.upperBandStart;
  }
  if (filters.ratingPreset === "1600-1699") {
    return rating >= PERSONAL_ANALYTICS_RATING_BOUNDARIES.upperBandStart && rating < PERSONAL_ANALYTICS_RATING_BOUNDARIES.highestBandStart;
  }
  if (filters.ratingPreset === "1700-plus") {
    return rating >= PERSONAL_ANALYTICS_RATING_BOUNDARIES.highestBandStart;
  }

  const isBelowMinimum = filters.ratingMin !== null && rating < filters.ratingMin;
  const isAboveMaximum = filters.ratingMax !== null && rating > filters.ratingMax;
  return !isBelowMinimum && !isAboveMaximum;
}

export function filterPersonalAnalyticsMatches(
  matches: PersonalAnalyticsMatch[],
  filters: PersonalAnalyticsFilters,
): PersonalAnalyticsMatch[] {
  return matches.filter((row) => {
    const isInTournament = !filters.tournamentId
      || row.tournamentId === filters.tournamentId;
    const isInPhase = filters.phase === "all"
      || row.phase === filters.phase;
    const isOnOrAfterStart = !filters.from || row.heldOn >= filters.from;
    const isOnOrBeforeEnd = !filters.to || row.heldOn <= filters.to;

    return isInTournament
      && isInPhase
      && isOnOrAfterStart
      && isOnOrBeforeEnd
      && matchesRatingPreset(row, filters);
  });
}

export function summarizePersonalAnalytics(
  matches: PersonalAnalyticsMatch[],
): PersonalAnalyticsSummary {
  let wins = 0;
  let ratedMatches = 0;
  let totalOpponentRating = 0;
  let pointsFor = 0;
  let pointsAgainst = 0;

  for (const row of matches) {
    if (row.isWin) wins += 1;
    if (row.opponentStartRating !== null) {
      ratedMatches += 1;
      totalOpponentRating += row.opponentStartRating;
    }
    pointsFor += row.ownScore;
    pointsAgainst += row.opponentScore;
  }

  return {
    matches: matches.length,
    wins,
    losses: matches.length - wins,
    winRate: percentage(wins, matches.length),
    averageOpponentRating: ratedMatches ? roundOne(totalOpponentRating / ratedMatches) : null,
    ratedMatches,
    pointsFor,
    pointsAgainst,
  };
}

interface FeatureAccumulator {
  name: string;
  wins: number;
  losses: number;
}

export function buildPersonalFeatureTrends(
  matches: PersonalAnalyticsMatch[],
  partsData: PartsData,
  source: "own" | "opponent",
  type: PersonalAnalyticsFeatureType,
  minimumSample: number,
  baselineWinRate: number,
): PersonalFeatureTrend[] {
  const accumulators = new Map<string, FeatureAccumulator>();

  for (const match of matches) {
    const beys = source === "own" ? match.ownBeys : match.opponentBeys;
    const features = buildDeckFeatures(beys, type, partsData);

    for (const [key, name] of features) {
      const current = accumulators.get(key) ?? { name, wins: 0, losses: 0 };
      if (match.isWin) {
        current.wins += 1;
      } else {
        current.losses += 1;
      }
      accumulators.set(key, current);
    }
  }

  const rows: PersonalFeatureTrend[] = [];
  for (const [key, value] of accumulators) {
    const matchCount = value.wins + value.losses;
    if (!(matchCount >= minimumSample)) continue;
    const winRate = percentage(value.wins, matchCount);
    rows.push({
      key,
      name: value.name,
      type,
      source,
      matches: matchCount,
      wins: value.wins,
      losses: value.losses,
      winRate,
      delta: roundOne(winRate - baselineWinRate),
    });
  }
  return rows.sort((left, right) => {
    return left.delta - right.delta
      || right.matches - left.matches
      || left.name.localeCompare(right.name, "ja");
  });
}

const DISPLAYED_TRENDS_PER_SIDE = 8;

/** 平均を上回る傾向は差と試合数順、下回る傾向は集計済みの順で表示する。 */
export function splitPersonalFeatureTrends(rows: readonly PersonalFeatureTrend[]) {
  const higher: PersonalFeatureTrend[] = [];
  const lower: PersonalFeatureTrend[] = [];
  for (const row of rows) {
    if (row.delta > 0) higher.push(row);
    else if (row.delta < 0 && lower.length < DISPLAYED_TRENDS_PER_SIDE) lower.push(row);
  }
  higher.sort((left, right) => right.delta - left.delta || right.matches - left.matches);
  return { higher: higher.slice(0, DISPLAYED_TRENDS_PER_SIDE), lower };
}

export function buildPersonalOpponentSummaries(
  matches: PersonalAnalyticsMatch[],
): PersonalOpponentSummary[] {
  const byOpponent = new Map<string, {
    wins: number;
    losses: number;
    pointsFor: number;
    pointsAgainst: number;
    meetings: PersonalOpponentMeeting[];
  }>();

  for (const match of matches) {
    const current = byOpponent.get(match.opponentId) ?? {
      wins: 0,
      losses: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      meetings: [],
    };
    if (match.isWin) {
      current.wins += 1;
    } else {
      current.losses += 1;
    }
    current.pointsFor += match.ownScore;
    current.pointsAgainst += match.opponentScore;
    current.meetings.push({
      tournamentId: match.tournamentId,
      tournamentName: match.tournamentName,
      heldOn: match.heldOn,
      matchId: match.matchId,
      phase: match.phase,
      ownScore: match.ownScore,
      opponentScore: match.opponentScore,
      isWin: match.isWin,
      opponentStartRating: match.opponentStartRating,
      opponentBeys: match.opponentBeys,
    });
    byOpponent.set(match.opponentId, current);
  }

  return Array.from(byOpponent, ([opponentId, value]) => {
    const matchCount = value.wins + value.losses;
    return {
      opponentId,
      matches: matchCount,
      wins: value.wins,
      losses: value.losses,
      winRate: percentage(value.wins, matchCount),
      pointsFor: value.pointsFor,
      pointsAgainst: value.pointsAgainst,
      meetings: value.meetings.sort((left, right) => {
        return right.heldOn.localeCompare(left.heldOn);
      }),
    };
  }).sort((left, right) => {
    return right.matches - left.matches
      || left.winRate - right.winRate
      || left.opponentId.localeCompare(right.opponentId);
  });
}
