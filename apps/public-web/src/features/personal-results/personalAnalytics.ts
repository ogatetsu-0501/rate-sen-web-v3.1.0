import {
  SPECIAL_LOCK_CHIP_NAMES,
  STATISTICS_PART_TYPE_IDS,
} from "@shared/constants";
import type {
  BeyDefinition,
  PartEntry,
  PartsData,
} from "@shared/types";
import type {
  LoadedPersonalData,
  PersonalAnalyticsFeatureType,
  PersonalAnalyticsFilters,
  PersonalAnalyticsMatch,
  PersonalAnalyticsSummary,
  PersonalFeatureTrend,
  PersonalOpponentMeeting,
  PersonalOpponentSummary,
} from "./types";

const CUSTOM_BLADE_TYPE_IDS = new Set<string>([
  STATISTICS_PART_TYPE_IDS.mainBlade,
  STATISTICS_PART_TYPE_IDS.metalBlade,
  STATISTICS_PART_TYPE_IDS.blade,
  STATISTICS_PART_TYPE_IDS.ratchetBlade,
  STATISTICS_PART_TYPE_IDS.assistBlade,
  STATISTICS_PART_TYPE_IDS.overBlade,
]);

const BIT_TYPE_IDS = new Set<string>([
  STATISTICS_PART_TYPE_IDS.bit,
  STATISTICS_PART_TYPE_IDS.ratchetBit,
]);

export const PERSONAL_ANALYTICS_FEATURE_LABELS: Record<PersonalAnalyticsFeatureType, string> = {
  blade: "ブレード",
  "blade-ratchet": "ブレード × ラチェット",
  "blade-bit": "ブレード × ビット",
  "blade-ratchet-bit": "ブレード × ラチェット × ビット",
  ratchet: "ラチェット",
  bit: "ビット",
};

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

function percentage(wins: number, matches: number): number {
  return matches ? roundOne((wins / matches) * 100) : 0;
}

function startRating(
  tournament: LoadedPersonalData["tournaments"][number],
  playerId: string,
): number | null {
  const rating = tournament.publicData.ratings.find((entry) => {
    return entry["player-id"] === playerId;
  });
  return rating ? roundOne(rating.rating - rating["rating-change"]) : null;
}

/**
 * 大会後レート - 当該大会の変動値 = その大会の開始時レート。
 * 不戦勝/不戦敗は登録構成の強弱分析を歪めるため分析対象外です。
 */
export function buildPersonalAnalyticsMatches(
  personalData: LoadedPersonalData,
): PersonalAnalyticsMatch[] {
  const matches: PersonalAnalyticsMatch[] = [];

  for (const tournament of personalData.tournaments) {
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
        opponentStartRating: startRating(tournament, opponentId),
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

/** 画面上の条件を変えるたび、復号済みメモリ上データだけで再集計します。 */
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

interface FeatureDefinition {
  key: string;
  name: string;
}

interface Components {
  blade: { keys: string[]; names: string[] };
  ratchet: { keys: string[]; names: string[] };
  bit: { keys: string[]; names: string[] };
}

function categoryOrder(partsData: PartsData): Map<string, number> {
  return new Map(partsData.categories.map((category) => [
    category["type-id"],
    category["sort-order"],
  ]));
}

function sortedResolvedParts(
  bey: BeyDefinition,
  partsById: Map<string, PartEntry>,
  order: Map<string, number>,
): PartEntry[] {
  return bey.parts
    .map((partId) => partsById.get(partId))
    .filter((part): part is PartEntry => !!part)
    .sort((left, right) => {
      const leftOrder = order.get(left["type-id"]) ?? Number.MAX_SAFE_INTEGER;
      const rightOrder = order.get(right["type-id"]) ?? Number.MAX_SAFE_INTEGER;
      return leftOrder - rightOrder
        || left.name.localeCompare(right.name, "ja")
        || left["part-id"].localeCompare(right["part-id"]);
    });
}

function lockToken(part: PartEntry): { key: string; name: string } {
  const special = SPECIAL_LOCK_CHIP_NAMES.find((name) => name === part.name.trim());
  return special
    ? { key: `lock:${special}`, name: special }
    : { key: "lock:plastic", name: "プラロックチップ" };
}

function componentsFor(
  bey: BeyDefinition,
  partsById: Map<string, PartEntry>,
  order: Map<string, number>,
): Components {
  const components: Components = {
    blade: { keys: [], names: [] },
    ratchet: { keys: [], names: [] },
    bit: { keys: [], names: [] },
  };

  for (const part of sortedResolvedParts(bey, partsById, order)) {
    if (part["type-id"] === STATISTICS_PART_TYPE_IDS.lockChip) {
      const token = lockToken(part);
      components.blade.keys.push(token.key);
      components.blade.names.push(token.name);
      continue;
    }
    if (CUSTOM_BLADE_TYPE_IDS.has(part["type-id"])) {
      components.blade.keys.push(part["part-id"]);
      components.blade.names.push(part.name);
      continue;
    }
    if (part["type-id"] === STATISTICS_PART_TYPE_IDS.ratchet) {
      components.ratchet.keys.push(part["part-id"]);
      components.ratchet.names.push(part.name);
      continue;
    }
    if (BIT_TYPE_IDS.has(part["type-id"])) {
      components.bit.keys.push(part["part-id"]);
      components.bit.names.push(part.name);
    }
  }

  return components;
}

function definitionFor(
  type: PersonalAnalyticsFeatureType,
  components: Components,
): FeatureDefinition | null {
  const hasBlade = !!components.blade.keys.length;
  const hasRatchet = !!components.ratchet.keys.length;
  const hasBit = !!components.bit.keys.length;

  if (type === "blade") {
    return hasBlade
      ? { key: components.blade.keys.join("|"), name: components.blade.names.join(" / ") }
      : null;
  }
  if (type === "ratchet") {
    return hasRatchet
      ? { key: components.ratchet.keys.join("|"), name: components.ratchet.names.join(" / ") }
      : null;
  }
  if (type === "bit") {
    return hasBit
      ? { key: components.bit.keys.join("|"), name: components.bit.names.join(" / ") }
      : null;
  }
  if (!hasBlade) {
    return null;
  }
  if (type === "blade-ratchet") {
    return hasRatchet ? {
      key: [...components.blade.keys, "ratchet", ...components.ratchet.keys].join("|"),
      name: [...components.blade.names, ...components.ratchet.names].join(" / "),
    } : null;
  }
  if (type === "blade-bit") {
    return hasBit ? {
      key: [...components.blade.keys, "bit", ...components.bit.keys].join("|"),
      name: [...components.blade.names, ...components.bit.names].join(" / "),
    } : null;
  }
  return hasRatchet && hasBit ? {
    key: [
      ...components.blade.keys,
      "ratchet",
      ...components.ratchet.keys,
      "bit",
      ...components.bit.keys,
    ].join("|"),
    name: [
      ...components.blade.names,
      ...components.ratchet.names,
      ...components.bit.names,
    ].join(" / "),
  } : null;
}

function deckFeatures(
  beys: BeyDefinition[],
  type: PersonalAnalyticsFeatureType,
  partsById: Map<string, PartEntry>,
  order: Map<string, number>,
): Map<string, string> {
  const features = new Map<string, string>();
  for (const bey of beys) {
    const definition = definitionFor(type, componentsFor(bey, partsById, order));
    if (definition) {
      // 同じ特徴が3ベイ内に複数あっても、その試合では1回だけ数えます。
      features.set(definition.key, definition.name);
    }
  }
  return features;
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
  const partsById = new Map(partsData.parts.map((part) => [part["part-id"], part]));
  const order = categoryOrder(partsData);
  const accumulators = new Map<string, FeatureAccumulator>();

  for (const match of matches) {
    const beys = source === "own" ? match.ownBeys : match.opponentBeys;
    const features = deckFeatures(beys, type, partsById, order);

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
