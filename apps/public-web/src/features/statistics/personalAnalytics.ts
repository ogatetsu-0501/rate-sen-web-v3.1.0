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
} from "./personalAnalyticsTypes";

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
    return rating < 1400;
  }
  if (filters.ratingPreset === "1400-1499") {
    return rating >= 1400 && rating < 1500;
  }
  if (filters.ratingPreset === "1500-1599") {
    return rating >= 1500 && rating < 1600;
  }
  if (filters.ratingPreset === "1600-1699") {
    return rating >= 1600 && rating < 1700;
  }
  if (filters.ratingPreset === "1700-plus") {
    return rating >= 1700;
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
    const tournamentMatches = !filters.tournamentId
      || row.tournamentId === filters.tournamentId;
    const phaseMatches = filters.phase === "all"
      || row.phase === filters.phase;
    const fromMatches = !filters.from || row.heldOn >= filters.from;
    const toMatches = !filters.to || row.heldOn <= filters.to;

    return tournamentMatches
      && phaseMatches
      && fromMatches
      && toMatches
      && matchesRatingPreset(row, filters);
  });
}

export function summarizePersonalAnalytics(
  matches: PersonalAnalyticsMatch[],
): PersonalAnalyticsSummary {
  const wins = matches.filter((row) => row.isWin).length;
  const rated = matches
    .map((row) => row.opponentStartRating)
    .filter((rating): rating is number => rating !== null);
  const pointsFor = matches.reduce((sum, row) => sum + row.ownScore, 0);
  const pointsAgainst = matches.reduce((sum, row) => sum + row.opponentScore, 0);

  return {
    matches: matches.length,
    wins,
    losses: matches.length - wins,
    winRate: percentage(wins, matches.length),
    averageOpponentRating: rated.length
      ? roundOne(rated.reduce((sum, rating) => sum + rating, 0) / rated.length)
      : null,
    ratedMatches: rated.length,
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

  return [...accumulators.entries()]
    .map(([key, value]) => {
      const matchCount = value.wins + value.losses;
      const winRate = percentage(value.wins, matchCount);
      return {
        key,
        name: value.name,
        type,
        source,
        matches: matchCount,
        wins: value.wins,
        losses: value.losses,
        winRate,
        delta: roundOne(winRate - baselineWinRate),
      };
    })
    .filter((row) => row.matches >= minimumSample)
    .sort((left, right) => {
      return left.delta - right.delta
        || right.matches - left.matches
        || left.name.localeCompare(right.name, "ja");
    });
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

  return [...byOpponent.entries()]
    .map(([opponentId, value]) => {
      const matchCount = value.wins + value.losses;
      return {
        opponentId,
        matches: matchCount,
        wins: value.wins,
        losses: value.losses,
        winRate: percentage(value.wins, matchCount),
        pointsFor: value.pointsFor,
        pointsAgainst: value.pointsAgainst,
        meetings: [...value.meetings].sort((left, right) => {
          return right.heldOn.localeCompare(left.heldOn);
        }),
      };
    })
    .sort((left, right) => {
      return right.matches - left.matches
        || left.winRate - right.winRate
        || left.opponentId.localeCompare(right.opponentId);
    });
}
