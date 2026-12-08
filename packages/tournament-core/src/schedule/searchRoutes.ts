import type { CandidateMatch } from "./roundRobinPairs";
import {
  areDisjoint, compareRouteEvaluations, currentProgressState, playerIdsInMatches,
  progressMetricsAfterMatch, routeKey, updatePlayedCounts, type RouteEvaluation,
} from "./routeMetrics";

const IDEAL_BALANCE_SEARCH_TIME_LIMIT_MS = 100;
const ZERO_PATH_TIME_LIMIT_MS = 500;

export function exactBestRoute(matches: CandidateMatch[]): number[] {
  const used = new Array(matches.length).fill(false) as boolean[];
  const playerIds = playerIdsInMatches(matches);
  const counts = new Map(playerIds.map((playerId) => [playerId, 0]));
  let bestRoute: number[] = [];
  let bestEvaluation: RouteEvaluation | null = null;

  function search(
    route: number[],
    consecutiveCountValue: number,
    peakProgressSpread: number,
    balancePenalty: number,
  ): void {
    if (bestEvaluation) {
      const hasWorseConsecutiveCount = consecutiveCountValue > bestEvaluation.consecutiveCount;
      const hasSameConsecutiveCount = consecutiveCountValue === bestEvaluation.consecutiveCount;
      const hasWorseSpread = peakProgressSpread > bestEvaluation.peakProgressSpread;
      const hasSameSpread = peakProgressSpread === bestEvaluation.peakProgressSpread;
      const hasWorseBalance = balancePenalty > bestEvaluation.balancePenalty;
      const isWorseSecondaryScore = hasWorseSpread || (hasSameSpread && hasWorseBalance);
      if (hasWorseConsecutiveCount || (hasSameConsecutiveCount && isWorseSecondaryScore)) {
        return;
      }
    }

    if (route.length === matches.length) {
      const evaluation: RouteEvaluation = {
        consecutiveCount: consecutiveCountValue,
        peakProgressSpread,
        balancePenalty,
        key: routeKey(route),
      };
      const isFirstRoute = !bestEvaluation;
      const isBetterRoute = !!bestEvaluation
        && compareRouteEvaluations(evaluation, bestEvaluation) < 0;
      if (isFirstRoute || isBetterRoute) {
        bestEvaluation = evaluation;
        bestRoute = [...route];
      }
      return;
    }

    const previousIndex = route.at(-1);
    const progressState = currentProgressState(counts, playerIds);
    const candidates: Array<{
      index: number;
      nextSpread: number;
      nextBalancePenalty: number;
    }> = [];
    for (let index = 0; index < matches.length; index += 1) {
      if (used[index]) {
        continue;
      }
      const metrics = progressMetricsAfterMatch(
        counts,
        matches[index],
        playerIds,
        progressState,
      );
      candidates.push({
        index,
        nextSpread: metrics.spread,
        nextBalancePenalty: metrics.balancePenalty,
      });
    }
    candidates.sort((left, right) => {
      const spreadDifference = left.nextSpread - right.nextSpread;
      if (spreadDifference) {
        return spreadDifference;
      }
      const balanceDifference = left.nextBalancePenalty - right.nextBalancePenalty;
      if (balanceDifference) {
        return balanceDifference;
      }
      return left.index - right.index;
    });

    for (const candidate of candidates) {
      const isConsecutive = previousIndex !== undefined
        && !areDisjoint(matches[previousIndex], matches[candidate.index]);
      const nextConsecutiveCount = consecutiveCountValue + (isConsecutive ? 1 : 0);

      used[candidate.index] = true;
      route.push(candidate.index);
      updatePlayedCounts(counts, matches[candidate.index], 1);
      const nextState = currentProgressState(counts, playerIds);
      const nextSpread = nextState.maxCount - nextState.minCount;
      const nextBalancePenalty = playerIds.length * nextState.squaredTotal
        - nextState.total * nextState.total;
      search(
        route,
        nextConsecutiveCount,
        Math.max(peakProgressSpread, nextSpread),
        balancePenalty + nextBalancePenalty,
      );
      updatePlayedCounts(counts, matches[candidate.index], -1);
      route.pop();
      used[candidate.index] = false;
    }
  }

  search([], 0, 0, 0);
  return bestRoute;
}

/**
 * 連戦0回の経路がある場合はそれを最優先で探します。
 * 候補順だけ消化試合数の偏りが小さい方へ寄せるため、連戦回避を犠牲にしません。
 */
/**
 * 連戦0かつ、進行中の消化試合数差が常に1以内になる理想経路を先に探します。
 * 差1は最初の1試合終了時点で必ず発生するため、3人以上では理論上の最小値です。
 */
export function findIdealBalancedZeroRoute(matches: CandidateMatch[]): number[] | null {
  const deadline = Date.now() + IDEAL_BALANCE_SEARCH_TIME_LIMIT_MS;
  const allIndexes = matches.map((_, index) => index);
  const used = new Array(matches.length).fill(false) as boolean[];
  const playerIds = playerIdsInMatches(matches);
  const counts = new Map(playerIds.map((playerId) => [playerId, 0]));
  const route: number[] = [];

  function search(): number[] | null {
    if (Date.now() > deadline) {
      return null;
    }
    if (route.length === matches.length) {
      return [...route];
    }

    const previousIndex = route.at(-1);
    const progressState = currentProgressState(counts, playerIds);
    const candidates = allIndexes
      .filter((index) => {
        if (used[index]) {
          return false;
        }
        return previousIndex === undefined
          || areDisjoint(matches[previousIndex], matches[index]);
      })
      .map((index) => {
        const metrics = progressMetricsAfterMatch(
          counts,
          matches[index],
          playerIds,
          progressState,
        );
        return {
          index,
          spread: metrics.spread,
          balancePenalty: metrics.balancePenalty,
        };
      })
      .filter((candidate) => candidate.spread <= 1)
      .sort((left, right) => {
        const balanceDifference = left.balancePenalty - right.balancePenalty;
        if (balanceDifference) {
          return balanceDifference;
        }
        return left.index - right.index;
      });

    for (const candidate of candidates) {
      used[candidate.index] = true;
      route.push(candidate.index);
      updatePlayedCounts(counts, matches[candidate.index], 1);
      const result = search();
      updatePlayedCounts(counts, matches[candidate.index], -1);
      if (result) {
        return result;
      }
      route.pop();
      used[candidate.index] = false;
    }
    return null;
  }

  return search();
}

export function findZeroCostRoute(matches: CandidateMatch[]): number[] | null {
  const deadline = Date.now() + ZERO_PATH_TIME_LIMIT_MS;
  const allIndexes = matches.map((_, index) => index);
  const used = new Array(matches.length).fill(false) as boolean[];
  const playerIds = playerIdsInMatches(matches);
  const counts = new Map(playerIds.map((playerId) => [playerId, 0]));

  function search(route: number[]): number[] | null {
    if (Date.now() > deadline) {
      return null;
    }
    if (route.length === matches.length) {
      return [...route];
    }

    const previousIndex = route.at(-1);
    const progressState = currentProgressState(counts, playerIds);
    const candidates = allIndexes
      .filter((index) => {
        if (used[index]) {
          return false;
        }
        return previousIndex === undefined || areDisjoint(matches[previousIndex], matches[index]);
      })
      .map((index) => {
        const metrics = progressMetricsAfterMatch(
          counts,
          matches[index],
          playerIds,
          progressState,
        );
        return {
          index,
          nextSpread: metrics.spread,
          nextBalancePenalty: metrics.balancePenalty,
        };
      })
      .sort((left, right) => {
        const spreadDifference = left.nextSpread - right.nextSpread;
        if (spreadDifference) {
          return spreadDifference;
        }
        const balanceDifference = left.nextBalancePenalty - right.nextBalancePenalty;
        if (balanceDifference) {
          return balanceDifference;
        }
        return left.index - right.index;
      });

    for (const candidate of candidates) {
      used[candidate.index] = true;
      route.push(candidate.index);
      updatePlayedCounts(counts, matches[candidate.index], 1);
      const result = search(route);
      updatePlayedCounts(counts, matches[candidate.index], -1);
      if (result) {
        return result;
      }
      route.pop();
      used[candidate.index] = false;
    }
    return null;
  }

  return search([]);
}
