import {
  DEFAULT_PRELIMINARY_MATCH_COUNT,
  INITIAL_RATING,
  MAX_PRELIMINARY_LEAGUES,
  MIN_PARTICIPANTS,
  PRELIMINARY_GROUPS,
} from "@shared/constants";
import type {
  PreliminaryGroupName,
  PreliminaryLeagueCount,
  RatingState,
  ScheduledMatch,
  TournamentRecord,
} from "@shared/types";
import { createInitialRatingState } from "./glicko2";
import { buildOptimizedPreliminarySchedule } from "./schedule";

function ratingFor(
  playerId: string,
  currentStates: Record<string, RatingState>,
): number {
  return currentStates[playerId]?.rating ?? INITIAL_RATING;
}

function compareTournamentOrder(
  left: Pick<TournamentRecord, "tournament-id" | "held-on" | "created-at">,
  right: Pick<TournamentRecord, "tournament-id" | "held-on" | "created-at">,
): number {
  return left["held-on"].localeCompare(right["held-on"])
    || left["created-at"].localeCompare(right["created-at"])
    || left["tournament-id"].localeCompare(right["tournament-id"]);
}

function protectedRatingGrantedBy(
  tournament: TournamentRecord,
  playerId: string,
): number | null {
  const grantsProtection = !!tournament["grants-next-placement-rating-protection"]
    && !!tournament["finalized-at"]
    && tournament["participant-ids"].includes(playerId);
  if (!grantsProtection) {
    return null;
  }

  const ratingResult = tournament["public-ratings"]?.find((rating) => {
    return rating["player-id"] === playerId;
  });
  const hasRatingDrop = !!ratingResult && ratingResult["rating-change"] < 0;
  if (!hasRatingDrop) {
    return null;
  }

  return Math.round((ratingResult.rating - ratingResult["rating-change"]) * 10) / 10;
}

/**
 * 次回組み分けレート保護を反映した、リーグ配置専用のレート状態を返します。
 * 保護大会の次に参加した大会で1回だけ消費され、実レート自体は変更しません。
 */
export function preliminaryAssignmentRatingStates(
  participantIds: string[],
  currentStates: Record<string, RatingState>,
  tournaments: TournamentRecord[],
  targetTournament: Pick<TournamentRecord, "tournament-id" | "held-on" | "created-at">,
): Record<string, RatingState> {
  const targetTournamentId = targetTournament["tournament-id"];
  const previousTournaments = tournaments
    .filter((tournament) => {
      const isTargetTournament = !!targetTournamentId
        && tournament["tournament-id"] === targetTournamentId;
      return !isTargetTournament && compareTournamentOrder(tournament, targetTournament) < 0;
    })
    .toSorted(compareTournamentOrder);

  const nextStates = { ...currentStates };
  for (const playerId of participantIds) {
    let protectedRating: number | null = null;

    for (const tournament of previousTournaments) {
      const isParticipant = tournament["participant-ids"].includes(playerId);
      if (!isParticipant) {
        continue;
      }

      // 参加した時点で、それ以前に付与された1回分の保護は消費します。
      protectedRating = protectedRatingGrantedBy(tournament, playerId);
    }

    if (protectedRating === null) {
      continue;
    }

    const currentState = currentStates[playerId];
    const currentRating = currentState?.rating ?? INITIAL_RATING;
    const placementRating = Math.max(currentRating, protectedRating);
    nextStates[playerId] = {
      ...(currentState ?? createInitialRatingState()),
      rating: placementRating,
    };
  }

  return nextStates;
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createSeededRandom(seedText: string): () => number {
  let state = hashString(seedText) || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4_294_967_296;
  };
}

function shuffleInPlace<T>(values: T[], random: () => number): void {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const targetIndex = Math.floor(random() * (index + 1));
    const currentValue = values[index];
    values[index] = values[targetIndex];
    values[targetIndex] = currentValue;
  }
}

/** レート降順に並べ、同レートだけseed付きで抽選した選手IDを返します。 */
export function seedTournamentPlayers(
  participantIds: string[],
  currentStates: Record<string, RatingState>,
  seedText: string,
): string[] {
  const random = createSeededRandom(seedText);
  const playerIdsByRating = new Map<number, string[]>();

  for (const playerId of participantIds) {
    const rating = ratingFor(playerId, currentStates);
    const sameRatingPlayerIds = playerIdsByRating.get(rating) ?? [];
    sameRatingPlayerIds.push(playerId);
    playerIdsByRating.set(rating, sameRatingPlayerIds);
  }

  const orderedPlayerIds: string[] = [];
  const ratings = [...playerIdsByRating.keys()].sort((left, right) => right - left);
  for (const rating of ratings) {
    const sameRatingPlayerIds = playerIdsByRating.get(rating) ?? [];
    sameRatingPlayerIds.sort((left, right) => left.localeCompare(right));
    shuffleInPlace(sameRatingPlayerIds, random);
    orderedPlayerIds.push(...sameRatingPlayerIds);
  }
  return orderedPlayerIds;
}

/** 参加人数を指定リーグ数へ均等配分し、余りはA→B→Cの順に1人ずつ足します。 */
export function leagueCapacitiesFor(
  participantCount: number,
  leagueCount: PreliminaryLeagueCount,
): number[] {
  const hasInvalidLeagueCount = leagueCount < 1 || leagueCount > MAX_PRELIMINARY_LEAGUES;
  if (hasInvalidLeagueCount) {
    throw new Error("予選リーグ数は1〜3にしてください。");
  }
  if (participantCount < 0) {
    throw new Error("参加人数が不正です。");
  }

  const baseCapacity = Math.floor(participantCount / leagueCount);
  const remainder = participantCount % leagueCount;
  return Array.from(
    { length: leagueCount },
    (_, leagueIndex) => baseCapacity + (leagueIndex < remainder ? 1 : 0),
  );
}

/** 全リーグで全員の試合数を完全に揃えられるnだけを返します。 */
export function availablePreliminaryMatchCounts(
  participantCount: number,
  leagueCount: PreliminaryLeagueCount,
): number[] {
  const capacities = leagueCapacitiesFor(participantCount, leagueCount);
  const smallestCapacity = Math.min(...capacities);
  if (smallestCapacity < 2) {
    return [];
  }

  const maxMatchCount = smallestCapacity - 1;
  const values: number[] = [];
  for (let matchCount = 1; matchCount <= maxMatchCount; matchCount += 1) {
    const isValidForAllLeagues = capacities.every((capacity) => {
      return (capacity * matchCount) % 2 === 0;
    });
    if (isValidForAllLeagues) {
      values.push(matchCount);
    }
  }
  return values;
}

/** 参加人数から選択可能な1〜3リーグだけを返します。 */
export function availablePreliminaryLeagueCounts(
  participantCount: number,
): PreliminaryLeagueCount[] {
  if (participantCount < MIN_PARTICIPANTS) {
    return [];
  }

  return ([1, 2, 3] as const).filter((leagueCount) => {
    const capacities = leagueCapacitiesFor(participantCount, leagueCount);
    return capacities.every((capacity) => capacity >= 2);
  });
}

/** デフォルト6試合。6が不可能なら6以下で最大の選択可能値を返します。 */
export function defaultPreliminaryMatchCount(
  participantCount: number,
  leagueCount: PreliminaryLeagueCount,
): number {
  const availableValues = availablePreliminaryMatchCounts(participantCount, leagueCount);
  const valuesAtOrBelowDefault = availableValues.filter((value) => {
    return value <= DEFAULT_PRELIMINARY_MATCH_COUNT;
  });
  return valuesAtOrBelowDefault.at(-1) ?? availableValues.at(0) ?? 0;
}


/** リーグ人数別試合数設定で使うkebab-caseキーを返します。 */
export function preliminaryLeagueSizeKey(playerCount: number): string {
  return `size-${playerCount}`;
}

/** 指定リーグ人数で選べる1人あたり試合数を返します。 */
export function availablePreliminaryMatchCountsForLeagueSize(playerCount: number): number[] {
  return availablePreliminaryMatchCounts(playerCount, 1);
}

/** 指定リーグ人数の既定試合数を返します。 */
export function defaultPreliminaryMatchCountForLeagueSize(playerCount: number): number {
  return defaultPreliminaryMatchCount(playerCount, 1);
}

/** 大会設定から、このリーグ人数で使う試合数を解決します。旧データは単一設定へフォールバックします。 */
export function preliminaryMatchCountForLeagueSize(
  tournament: TournamentRecord,
  playerCount: number,
): number {
  const key = preliminaryLeagueSizeKey(playerCount);
  return tournament["preliminary-match-counts-by-league-size"]?.[key]
    ?? tournament["preliminary-match-count"];
}

/**
 * レート降順に並べ、同レートは先にランダム化します。
 * その後、各リーグ境界の2人だけを50%で入れ替えます。
 */
export function assignPreliminaryGroups(
  participantIds: string[],
  currentStates: Record<string, RatingState>,
  seedText: string,
  leagueCount: PreliminaryLeagueCount,
): Partial<Record<PreliminaryGroupName, string[]>> {
  const capacities = leagueCapacitiesFor(participantIds.length, leagueCount);
  const random = createSeededRandom(`${seedText}:boundary`);
  const orderedPlayerIds = seedTournamentPlayers(
    participantIds,
    currentStates,
    `${seedText}:rating-tie`,
  );

  const assignments: string[][] = [];
  let offset = 0;
  for (const capacity of capacities) {
    const nextOffset = offset + capacity;
    assignments.push(orderedPlayerIds.slice(offset, nextOffset));
    offset = nextOffset;
  }

  // 境界にいる2人だけを抽選し、それ以外の順位順は維持します。
  for (let upperIndex = 0; upperIndex < assignments.length - 1; upperIndex += 1) {
    const lowerIndex = upperIndex + 1;
    const upperGroup = assignments[upperIndex];
    const lowerGroup = assignments[lowerIndex];
    const upperBoundaryPlayer = upperGroup.at(-1);
    const lowerBoundaryPlayer = lowerGroup.at(0);
    const hasBoundaryPlayers = !!upperBoundaryPlayer && !!lowerBoundaryPlayer;
    const shouldSwap = hasBoundaryPlayers && random() < 0.5;
    if (!shouldSwap) {
      continue;
    }
    upperGroup[upperGroup.length - 1] = lowerBoundaryPlayer;
    lowerGroup[0] = upperBoundaryPlayer;
  }

  const groups: Partial<Record<PreliminaryGroupName, string[]>> = {};
  for (let leagueIndex = 0; leagueIndex < assignments.length; leagueIndex += 1) {
    groups[PRELIMINARY_GROUPS[leagueIndex]] = assignments[leagueIndex];
  }
  return groups;
}

/** 大会の全予選カードを、連戦回避を最優先し、その次に消化試合数が均等になる順序で返します。 */
export function buildPreliminarySchedule(
  tournament: TournamentRecord,
): ScheduledMatch[] {
  return buildOptimizedPreliminarySchedule(tournament);
}
