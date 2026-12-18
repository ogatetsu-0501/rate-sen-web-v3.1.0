import type { PartsData } from "@shared/types";
import { BEY_FEATURE_LABELS, createDeckFeatureReader } from "@public/lib/beyFeatures";
import type { BeyFeatureType } from "@public/lib/beyFeatures";
import type { DecryptedTournamentData } from "@public/lib/privateTournamentData";

import type {
  FeatureOption,
  RatingRange,
  StatisticsComparisonSummary,
  StatisticsPerspectiveMatch,
} from "./types";

export const FEATURE_TYPE_OPTIONS = (Object.entries(BEY_FEATURE_LABELS) as Array<[BeyFeatureType, string]>)
  .map(([value, label]) => ({ value, label }));

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

function tournamentStartRatings(tournament: DecryptedTournamentData): Map<string, number> {
  return new Map(tournament.publicData.ratings.map((rating) => [
    rating["player-id"],
    roundOne(rating.rating - rating["rating-change"]),
  ]));
}

export function buildStatisticsPerspectiveMatches(
  tournaments: DecryptedTournamentData[],
): StatisticsPerspectiveMatch[] {
  const rows: StatisticsPerspectiveMatch[] = [];

  for (const tournament of tournaments) {
    const startRatings = tournamentStartRatings(tournament);
    for (const match of tournament.publicData.matches) {
      if (match["is-forfeit"]) {
        continue;
      }
      const score = tournament.privateData.results[match["match-id"]];
      if (!score) {
        continue;
      }

      const player1Id = match["player-1-id"];
      const player2Id = match["player-2-id"];
      const player1Score = score[0];
      const player2Score = score[1];

      rows.push({
        tournamentId: tournament.index["tournament-id"],
        heldOn: tournament.index["held-on"],
        matchId: match["match-id"],
        actorId: player1Id,
        opponentId: player2Id,
        actorStartRating: startRatings.get(player1Id) ?? null,
        opponentStartRating: startRatings.get(player2Id) ?? null,
        beys: tournament.privateData["bey-entries"][player1Id] ?? [],
        isWin: player1Score > player2Score,
        pointsFor: player1Score,
        pointsAgainst: player2Score,
      });
      rows.push({
        tournamentId: tournament.index["tournament-id"],
        heldOn: tournament.index["held-on"],
        matchId: match["match-id"],
        actorId: player2Id,
        opponentId: player1Id,
        actorStartRating: startRatings.get(player2Id) ?? null,
        opponentStartRating: startRatings.get(player1Id) ?? null,
        beys: tournament.privateData["bey-entries"][player2Id] ?? [],
        isWin: player2Score > player1Score,
        pointsFor: player2Score,
        pointsAgainst: player1Score,
      });
    }
  }

  return rows;
}

export function summarizeComparisonMatches(
  matches: readonly StatisticsPerspectiveMatch[],
): StatisticsComparisonSummary {
  let wins = 0;
  let totalPointsFor = 0;
  let totalPointsAgainst = 0;
  let totalPointDifference = 0;
  matches.forEach(match => {
    const { isWin, pointsFor, pointsAgainst } = match;
    if (isWin) wins += 1;
    totalPointsFor += pointsFor;
    totalPointsAgainst += pointsAgainst;
    totalPointDifference = totalPointDifference + pointsFor - pointsAgainst;
  });

  return {
    matches: matches.length,
    wins,
    losses: matches.length - wins,
    winRate: matches.length ? roundOne((wins / matches.length) * 100) : 0,
    averagePointsFor: matches.length ? roundOne(totalPointsFor / matches.length) : 0,
    averagePointsAgainst: matches.length ? roundOne(totalPointsAgainst / matches.length) : 0,
    averagePointDifference: matches.length ? roundOne(totalPointDifference / matches.length) : 0,
  };
}

export function buildRatingRange(
  min: number | null,
  max: number | null,
): RatingRange {
  if (min !== null && max !== null && min > max) {
    return { min, max, label: "下限は上限以下にしてください", available: false };
  }

  if (min === null && max === null) {
    return { min: null, max: null, label: "全レート", available: true };
  }
  if (min !== null && max === null) {
    return { min, max: null, label: `${min}以上`, available: true };
  }
  if (min === null && max !== null) {
    return { min: null, max, label: `${max}以下`, available: true };
  }
  return { min, max, label: `${min} 〜 ${max}`, available: true };
}

function filterMatchesByRatingRange(
  matches: StatisticsPerspectiveMatch[],
  range: RatingRange,
): StatisticsPerspectiveMatch[] {
  if (!range.available) {
    return matches;
  }
  if (range.min === null && range.max === null) {
    return matches;
  }

  return matches.filter((match) => {
    if (match.actorStartRating === null) {
      return false;
    }
    const isBelowMinimum = range.min !== null && match.actorStartRating < range.min;
    const isAboveMaximum = range.max !== null && match.actorStartRating > range.max;
    return !isBelowMinimum && !isAboveMaximum;
  });
}

export function filterReferenceMatches(
  matches: StatisticsPerspectiveMatch[],
  playerId: string,
  range: RatingRange,
): StatisticsPerspectiveMatch[] {
  if (!range.available) {
    return [];
  }
  return filterMatchesByRatingRange(matches, range)
    .filter((match) => match.actorId !== playerId);
}

function createMatchFeatureReader(parts: PartsData, type: BeyFeatureType) {
  const readDeckFeatures = createDeckFeatureReader(type, parts);
  // 同じ大会・選手の対戦行は同じ登録デッキを共有する。再利用はこの集計内だけに限る。
  const byDeck = new WeakMap<StatisticsPerspectiveMatch["beys"], Map<string, string>>();
  return (match: StatisticsPerspectiveMatch): ReadonlyMap<string, string> => {
    const deck = match.beys;
    let features = byDeck.get(deck);
    if (!features) {
      features = readDeckFeatures(deck);
      byDeck.set(deck, features);
    }
    return features;
  };
}

export function buildFeatureOptions(
  matches: StatisticsPerspectiveMatch[],
  parts: PartsData,
  type: BeyFeatureType,
): FeatureOption[] {
  if (!matches.length) return [];
  const getFeatures = createMatchFeatureReader(parts, type);
  const byKey = new Map<string, FeatureOption>();

  for (const match of matches) {
    for (const [key, name] of getFeatures(match)) {
      const current = byKey.get(key) ?? { key, name, matches: 0 };
      current.matches += 1;
      byKey.set(key, current);
    }
  }

  return [...byKey.values()].sort((left, right) => {
    return right.matches - left.matches || left.name.localeCompare(right.name, "ja");
  });
}

export function filterMatchesByFeature(
  matches: StatisticsPerspectiveMatch[],
  parts: PartsData,
  type: BeyFeatureType,
  featureKey: string,
): StatisticsPerspectiveMatch[] {
  if (!featureKey || !matches.length) {
    return [];
  }
  const getFeatures = createMatchFeatureReader(parts, type);
  return matches.filter((match) => getFeatures(match).has(featureKey));
}
