import type { BeyDefinition, PartsData } from "@shared/types";
import {
  BEY_FEATURE_LABELS,
  buildDeckFeatures,
  type BeyFeatureType,
} from "@public/lib/beyFeatures";
import type { DecryptedTournamentData } from "@public/lib/privateTournamentData";

export type RatingRangePreset = "plus-minus-50" | "plus-minus-100" | "plus-minus-200" | "custom";

export interface StatisticsPerspectiveMatch {
  tournamentId: string;
  heldOn: string;
  matchId: string;
  actorId: string;
  opponentId: string;
  actorStartRating: number | null;
  opponentStartRating: number | null;
  beys: BeyDefinition[];
  isWin: boolean;
  pointsFor: number;
  pointsAgainst: number;
}

export interface StatisticsComparisonSummary {
  matches: number;
  wins: number;
  losses: number;
  winRate: number;
  averagePointsFor: number;
  averagePointDifference: number;
}

export interface FeatureOption {
  key: string;
  name: string;
  matches: number;
}

export interface RatingRange {
  min: number | null;
  max: number | null;
  label: string;
  available: boolean;
}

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
  matches: StatisticsPerspectiveMatch[],
): StatisticsComparisonSummary {
  const wins = matches.filter((match) => match.isWin).length;
  const totalPoints = matches.reduce((sum, match) => sum + match.pointsFor, 0);
  const totalPointDifference = matches.reduce(
    (sum, match) => sum + match.pointsFor - match.pointsAgainst,
    0,
  );

  return {
    matches: matches.length,
    wins,
    losses: matches.length - wins,
    winRate: matches.length ? roundOne((wins / matches.length) * 100) : 0,
    averagePointsFor: matches.length ? roundOne(totalPoints / matches.length) : 0,
    averagePointDifference: matches.length ? roundOne(totalPointDifference / matches.length) : 0,
  };
}

export function resolveRatingRange(
  preset: RatingRangePreset,
  currentRating: number | null,
  customMin: number | null,
  customMax: number | null,
): RatingRange {
  if (preset === "custom") {
    const label = customMin === null && customMax === null
      ? "指定なし"
      : `${customMin ?? "下限なし"} 〜 ${customMax ?? "上限なし"}`;
    return { min: customMin, max: customMax, label, available: true };
  }

  if (currentRating === null) {
    return { min: null, max: null, label: "レート未取得", available: false };
  }

  const width = preset === "plus-minus-50" ? 50 : preset === "plus-minus-100" ? 100 : 200;
  const min = roundOne(currentRating - width);
  const max = roundOne(currentRating + width);
  return { min, max, label: `${min} 〜 ${max}`, available: true };
}

export function filterMatchesByRatingRange(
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
    const belowMinimum = range.min !== null && match.actorStartRating < range.min;
    const aboveMaximum = range.max !== null && match.actorStartRating > range.max;
    return !belowMinimum && !aboveMaximum;
  });
}

export function filterPeerMatches(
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

export function buildFeatureOptions(
  matches: StatisticsPerspectiveMatch[],
  parts: PartsData,
  type: BeyFeatureType,
): FeatureOption[] {
  const byKey = new Map<string, FeatureOption>();

  for (const match of matches) {
    for (const [key, name] of buildDeckFeatures(match.beys, type, parts)) {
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
  if (!featureKey) {
    return [];
  }
  return matches.filter((match) => buildDeckFeatures(match.beys, type, parts).has(featureKey));
}
