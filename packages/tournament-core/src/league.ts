import {
  INITIAL_RATING,
  MAX_PARTICIPANTS,
  MIN_PARTICIPANTS,
  PRELIMINARY_GROUPS,
  SINGLE_LEAGUE_MAX_PARTICIPANTS,
  TWO_LEAGUE_MAX_PARTICIPANTS,
} from "@shared/constants";
import type {
  PreliminaryGroupName,
  RatingState,
  ScheduledMatch,
  TournamentRecord,
} from "@shared/types";
import { buildOptimizedPreliminarySchedule } from "./schedule";

/** 参加人数から、確定済みの区分に従ってリーグ数を返します。 */
export function leagueCountFor(participantCount: number): number {
  const isTooFew = participantCount < MIN_PARTICIPANTS;
  const isTooMany = participantCount > MAX_PARTICIPANTS;
  if (isTooFew || isTooMany) {
    throw new Error(
      `大会参加者は${MIN_PARTICIPANTS}〜${MAX_PARTICIPANTS}名にしてください。`,
    );
  }
  if (participantCount <= SINGLE_LEAGUE_MAX_PARTICIPANTS) {
    return 1;
  }
  if (participantCount <= TWO_LEAGUE_MAX_PARTICIPANTS) {
    return 2;
  }
  return 3;
}

function leagueCapacities(
  participantCount: number,
  leagueCount: number,
): number[] {
  const baseCapacity = Math.floor(participantCount / leagueCount);
  const remainder = participantCount % leagueCount;
  return Array.from(
    { length: leagueCount },
    (_, leagueIndex) => baseCapacity + (leagueIndex < remainder ? 1 : 0),
  );
}

function splitCapacityIntoTiers(capacity: number): [number, number, number] {
  const baseSize = Math.floor(capacity / 3);
  const remainder = capacity % 3;
  return [baseSize, baseSize + remainder, baseSize];
}

function ratingFor(
  playerId: string,
  currentStates: Record<string, RatingState>,
): number {
  return currentStates[playerId]?.rating ?? INITIAL_RATING;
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

function shuffleInPlace(values: string[], random: () => number): void {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const targetIndex = Math.floor(random() * (index + 1));
    const currentValue = values[index];
    values[index] = values[targetIndex];
    values[targetIndex] = currentValue;
  }
}

/** レート帯と隣接リーグ境界のランダム枠から予選組分けを作ります。 */
export function assignPreliminaryGroups(
  participantIds: string[],
  currentStates: Record<string, RatingState>,
  seedText: string,
): Partial<Record<PreliminaryGroupName, string[]>> {
  const leagueCount = leagueCountFor(participantIds.length);
  const capacities = leagueCapacities(participantIds.length, leagueCount);
  const random = createSeededRandom(seedText);
  const orderedPlayerIds = [...participantIds].sort((left, right) => {
    const ratingDifference = ratingFor(right, currentStates) - ratingFor(left, currentStates);
    if (ratingDifference) {
      return ratingDifference;
    }
    return left.localeCompare(right);
  });
  const ratingOrder = new Map(
    orderedPlayerIds.map((playerId, index) => [playerId, index]),
  );

  const tiersByLeague: string[][][] = [];
  let offset = 0;
  for (const capacity of capacities) {
    const tierSizes = splitCapacityIntoTiers(capacity);
    const leagueTiers: string[][] = [];
    for (const tierSize of tierSizes) {
      const nextOffset = offset + tierSize;
      leagueTiers.push(orderedPlayerIds.slice(offset, nextOffset));
      offset = nextOffset;
    }
    tiersByLeague.push(leagueTiers);
  }

  const assignments = tiersByLeague.map((leagueTiers) => [...leagueTiers[1]]);
  assignments[0].push(...tiersByLeague[0][0]);
  assignments.at(-1)?.push(...tiersByLeague.at(-1)![2]);

  for (let upperIndex = 0; upperIndex < leagueCount - 1; upperIndex += 1) {
    const lowerIndex = upperIndex + 1;
    const boundaryPlayers = [
      ...tiersByLeague[upperIndex][2],
      ...tiersByLeague[lowerIndex][0],
    ];
    shuffleInPlace(boundaryPlayers, random);
    const upperRemaining = capacities[upperIndex] - assignments[upperIndex].length;
    assignments[upperIndex].push(...boundaryPlayers.slice(0, upperRemaining));
    assignments[lowerIndex].push(...boundaryPlayers.slice(upperRemaining));
  }

  const groups: Partial<Record<PreliminaryGroupName, string[]>> = {};
  for (let leagueIndex = 0; leagueIndex < assignments.length; leagueIndex += 1) {
    const groupName = PRELIMINARY_GROUPS[leagueIndex];
    groups[groupName] = assignments[leagueIndex].sort((left, right) => {
      return (ratingOrder.get(left) ?? 0) - (ratingOrder.get(right) ?? 0);
    });
  }
  return groups;
}

/** 大会の全予選カードを、各グループ内で連戦が少ない順序にして返します。 */
export function buildPreliminarySchedule(
  tournament: TournamentRecord,
): ScheduledMatch[] {
  return buildOptimizedPreliminarySchedule(tournament);
}
