import type { ScheduledMatch } from "@shared/types";
import type { CandidateMatch } from "./roundRobinPairs";

/** 前後2試合で共通する選手IDを返します。 */
export function sharedPlayerIds(
  firstMatch: Pick<ScheduledMatch, "player-1-management-id" | "player-2-management-id">,
  secondMatch: Pick<ScheduledMatch, "player-1-management-id" | "player-2-management-id">,
): string[] {
  const firstPlayerIds = new Set([
    firstMatch["player-1-management-id"],
    firstMatch["player-2-management-id"],
  ]);
  return [
    secondMatch["player-1-management-id"],
    secondMatch["player-2-management-id"],
  ].filter((playerId) => firstPlayerIds.has(playerId));
}

/** 対戦順の中で同じ選手が前後の試合へ続けて出る回数を返します。 */
export function consecutiveMatchCount(
  schedule: Pick<ScheduledMatch, "player-1-management-id" | "player-2-management-id">[],
): number {
  let count = 0;
  for (let index = 0; index < schedule.length - 1; index += 1) {
    if (sharedPlayerIds(schedule[index], schedule[index + 1]).length) {
      count += 1;
    }
  }
  return count;
}

export function areDisjoint(firstMatch: CandidateMatch, secondMatch: CandidateMatch): boolean {
  return !sharedPlayerIds(firstMatch, secondMatch).length;
}

export function routeKey(route: number[]): string {
  return route.map((value) => value.toString().padStart(4, "0")).join("-");
}

export interface RouteEvaluation {
  consecutiveCount: number;
  peakProgressSpread: number;
  balancePenalty: number;
  key: string;
}

interface ProgressMetrics {
  spread: number;
  balancePenalty: number;
}

interface ProgressState {
  minCount: number;
  maxCount: number;
  minCountFrequency: number;
  total: number;
  squaredTotal: number;
}

/**
 * 対戦カードに登場する選手IDを、元カードの並びを保ったまま取得します。
 * 対戦順の均等化は、この全選手を対象に「何試合消化したか」を比較します。
 */
export function playerIdsInMatches(matches: CandidateMatch[]): string[] {
  const playerIds = new Set<string>();
  for (const match of matches) {
    playerIds.add(match["player-1-management-id"]);
    playerIds.add(match["player-2-management-id"]);
  }
  return [...playerIds];
}

/** 対戦1件を消化試合数へ加算・減算します。探索のバックトラックでも共用します。 */
export function updatePlayedCounts(
  counts: Map<string, number>,
  match: CandidateMatch,
  delta: 1 | -1,
): void {
  const playerIds = [
    match["player-1-management-id"],
    match["player-2-management-id"],
  ];
  for (const playerId of playerIds) {
    const nextCount = (counts.get(playerId) ?? 0) + delta;
    counts.set(playerId, nextCount);
  }
}

/** 現在の消化試合数から、候補評価に使う集計値を1回だけ作ります。 */
export function currentProgressState(
  counts: Map<string, number>,
  playerIds: string[],
): ProgressState {
  if (!playerIds.length) {
    return {
      minCount: 0,
      maxCount: 0,
      minCountFrequency: 0,
      total: 0,
      squaredTotal: 0,
    };
  }

  let minCount = Number.POSITIVE_INFINITY;
  let maxCount = Number.NEGATIVE_INFINITY;
  let minCountFrequency = 0;
  let total = 0;
  let squaredTotal = 0;

  for (const playerId of playerIds) {
    const count = counts.get(playerId) ?? 0;
    total += count;
    squaredTotal += count * count;
    if (count < minCount) {
      minCount = count;
      minCountFrequency = 1;
    } else if (count === minCount) {
      minCountFrequency += 1;
    }
    maxCount = Math.max(maxCount, count);
  }

  return {
    minCount,
    maxCount,
    minCountFrequency,
    total,
    squaredTotal,
  };
}

/**
 * 候補1試合を追加した直後の進行差と偏りをO(1)で計算します。
 * 実際のcountsは変更しないため、全候補の比較にそのまま使えます。
 */
export function progressMetricsAfterMatch(
  counts: Map<string, number>,
  match: CandidateMatch,
  playerIds: string[],
  state: ProgressState,
): ProgressMetrics {
  const firstCount = counts.get(match["player-1-management-id"]) ?? 0;
  const secondCount = counts.get(match["player-2-management-id"]) ?? 0;
  const incrementedMinCount = Number(firstCount === state.minCount)
    + Number(secondCount === state.minCount);
  const nextMinCount = incrementedMinCount === state.minCountFrequency
    ? state.minCount + 1
    : state.minCount;
  const nextMaxCount = Math.max(
    state.maxCount,
    firstCount + 1,
    secondCount + 1,
  );
  const nextTotal = state.total + 2;
  const nextSquaredTotal = state.squaredTotal
    + firstCount * 2 + 1
    + secondCount * 2 + 1;
  const balancePenalty = playerIds.length * nextSquaredTotal - nextTotal * nextTotal;

  return {
    spread: nextMaxCount - nextMinCount,
    balancePenalty,
  };
}

/**
 * 対戦順全体の評価値を返します。
 * 比較時は必ず「連戦回数 → 消化試合数の偏り」の順に見るため、均等化で連戦を増やしません。
 */
export function evaluateRoute(route: number[], matches: CandidateMatch[]): RouteEvaluation {
  const playerIds = playerIdsInMatches(matches);
  const counts = new Map(playerIds.map((playerId) => [playerId, 0]));
  let balancePenalty = 0;
  let peakProgressSpread = 0;
  let consecutiveCountValue = 0;

  for (let routeIndex = 0; routeIndex < route.length; routeIndex += 1) {
    const matchIndex = route[routeIndex];
    const match = matches[matchIndex];
    const previousMatchIndex = routeIndex > 0 ? route[routeIndex - 1] : undefined;
    const hasPreviousMatch = previousMatchIndex !== undefined;
    const isConsecutive = hasPreviousMatch
      && !areDisjoint(matches[previousMatchIndex], match);
    if (isConsecutive) {
      consecutiveCountValue += 1;
    }

    updatePlayedCounts(counts, match, 1);
    const progressState = currentProgressState(counts, playerIds);
    peakProgressSpread = Math.max(
      peakProgressSpread,
      progressState.maxCount - progressState.minCount,
    );
    balancePenalty += playerIds.length * progressState.squaredTotal
      - progressState.total * progressState.total;
  }

  return {
    consecutiveCount: consecutiveCountValue,
    peakProgressSpread,
    balancePenalty,
    key: routeKey(route),
  };
}

/** 第1優先=連戦、第2優先=進行中の試合数偏り、第3優先=固定順で比較します。 */
export function compareRouteEvaluations(left: RouteEvaluation, right: RouteEvaluation): number {
  const consecutiveDifference = left.consecutiveCount - right.consecutiveCount;
  if (consecutiveDifference) {
    return consecutiveDifference;
  }

  const spreadDifference = left.peakProgressSpread - right.peakProgressSpread;
  if (spreadDifference) {
    return spreadDifference;
  }

  const balanceDifference = left.balancePenalty - right.balancePenalty;
  if (balanceDifference) {
    return balanceDifference;
  }
  return left.key.localeCompare(right.key);
}

/** 小規模カードは全探索し、連戦最小の中で最も均等に進む順番を厳密に選びます。 */
