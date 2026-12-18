import { evenDeletionLayers, indexPairKey } from "./roundRobinPairs";
import type { CandidateMatch } from "./roundRobinPairs";
import { areDisjoint, compareRouteEvaluations, currentProgressState, evaluateRoute, playerIdsInMatches, progressMetricsAfterMatch, updatePlayedCounts } from "./routeMetrics";
import { exactBestRoute, findIdealBalancedZeroRoute, findZeroCostRoute } from "./searchRoutes";

const EXACT_SEARCH_MAX_MATCHES = 8;
const ZERO_PATH_SEARCH_MAX_MATCHES = 26;
const GREEDY_ATTEMPTS = 32;

function xorshift(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4_294_967_296;
  };
}

/**
 * 大規模カードはO(M²)の貪欲探索を複数回行います。
 * 各手で「連戦しない候補」を先に絞り、その中だけで消化試合数の均等さを比較します。
 */
function greedyRoute(matches: CandidateMatch[], seed: number): number[] {
  const random = xorshift(seed);
  const remaining = new Set(matches.map((_, index) => index));
  const route: number[] = [];
  const playerIds = playerIdsInMatches(matches);
  const counts = new Map(playerIds.map((playerId) => [playerId, 0]));
  let currentIndex = Math.floor(random() * matches.length);

  while (remaining.size) {
    if (!remaining.has(currentIndex)) {
      currentIndex = [...remaining][0];
    }

    route.push(currentIndex);
    remaining.delete(currentIndex);
    updatePlayedCounts(counts, matches[currentIndex], 1);
    if (!remaining.size) {
      break;
    }

    const remainingIndexes = [...remaining];
    const disjointCandidates = remainingIndexes.filter((candidateIndex) => {
      return areDisjoint(matches[currentIndex], matches[candidateIndex]);
    });
    const candidates = disjointCandidates.length ? disjointCandidates : remainingIndexes;
    const progressState = currentProgressState(counts, playerIds);
    let bestSpread = Number.POSITIVE_INFINITY;
    let bestBalancePenalty = Number.POSITIVE_INFINITY;
    const balancedCandidates: number[] = [];

    for (const candidateIndex of candidates) {
      const metrics = progressMetricsAfterMatch(
        counts,
        matches[candidateIndex],
        playerIds,
        progressState,
      );
      const hasBetterSpread = metrics.spread < bestSpread;
      const hasSameSpread = metrics.spread === bestSpread;
      const hasBetterBalance = metrics.balancePenalty < bestBalancePenalty;
      if (hasBetterSpread || (hasSameSpread && hasBetterBalance)) {
        bestSpread = metrics.spread;
        bestBalancePenalty = metrics.balancePenalty;
        balancedCandidates.length = 0;
        balancedCandidates.push(candidateIndex);
        continue;
      }
      const hasSameBalance = metrics.balancePenalty === bestBalancePenalty;
      if (hasSameSpread && hasSameBalance) {
        balancedCandidates.push(candidateIndex);
      }
    }

    const randomIndex = Math.floor(random() * balancedCandidates.length);
    currentIndex = balancedCandidates[randomIndex];
  }
  return route;
}

/**
 * 偶数人数では、採用カード自体が「全員が1試合ずつ行う完全マッチング」の集合です。
 * そのレイヤーを保ったまま並べることで、均等進行を保証しつつ連戦を最小化します。
 */
function balancedEvenRoute(
  matches: CandidateMatch[],
  playerIds: string[],
  matchCount: number,
): number[] | null {
  const isEvenPlayerCount = playerIds.length % 2 === 0;
  if (!isEvenPlayerCount || !playerIds.length) {
    return null;
  }

  const maxMatchCount = playerIds.length - 1;
  const deleteCount = maxMatchCount - matchCount;
  const layers = evenDeletionLayers(playerIds.length).slice(deleteCount);
  const playerIndexById = new Map(
    playerIds.map((playerId, index) => [playerId, index]),
  );
  const matchIndexByPairKey = new Map<string, number>();

  for (let matchIndex = 0; matchIndex < matches.length; matchIndex += 1) {
    const match = matches[matchIndex];
    const firstIndex = playerIndexById.get(match["player-1-management-id"]);
    const secondIndex = playerIndexById.get(match["player-2-management-id"]);
    const hasPlayerIndexes = firstIndex !== undefined && secondIndex !== undefined;
    if (!hasPlayerIndexes) {
      return null;
    }
    matchIndexByPairKey.set(indexPairKey(firstIndex, secondIndex), matchIndex);
  }

  const route: number[] = [];
  let previousMatchIndex: number | null = null;

  for (const layer of layers) {
    const layerMatchIndexes: number[] = [];
    for (const [firstIndex, secondIndex] of layer) {
      const matchIndex = matchIndexByPairKey.get(indexPairKey(firstIndex, secondIndex));
      if (matchIndex === undefined) {
        return null;
      }
      layerMatchIndexes.push(matchIndex);
    }

    // レイヤー内は全カードが互いに非連戦です。
    // 先頭だけ前レイヤー末尾と重ならないカードを選べば、6人以上では連戦0になります。
    let firstLayerMatchPosition = 0;
    if (previousMatchIndex !== null) {
      const previousIndex = previousMatchIndex;
      const disjointPosition = layerMatchIndexes.findIndex((matchIndex) => {
        return areDisjoint(matches[previousIndex], matches[matchIndex]);
      });
      if (disjointPosition >= 0) {
        firstLayerMatchPosition = disjointPosition;
      }
    }

    const [firstLayerMatchIndex] = layerMatchIndexes.splice(firstLayerMatchPosition, 1);
    const orderedLayer = [firstLayerMatchIndex, ...layerMatchIndexes];
    route.push(...orderedLayer);
    previousMatchIndex = orderedLayer.at(-1) ?? previousMatchIndex;
  }

  const hasAllMatches = route.length === matches.length;
  return hasAllMatches ? route : null;
}

export function optimizedRoute(
  matches: CandidateMatch[],
  playerIds: string[],
  matchCount: number,
): number[] {
  if (matches.length <= 1) {
    return matches.map((_, index) => index);
  }

  // 偶数人数は完全マッチングのレイヤーをそのまま使うことで、
  // 第1優先の連戦回避と第2優先の均等進行を同時に満たします。
  const evenRoute = balancedEvenRoute(matches, playerIds, matchCount);
  if (evenRoute) {
    return evenRoute;
  }

  // 小規模カードは全探索して、優先順位どおりの最適解を確定します。
  if (matches.length <= EXACT_SEARCH_MAX_MATCHES) {
    return exactBestRoute(matches);
  }

  // 大きい表では先に高速な貪欲探索を複数回行います。
  // 連戦0かつ進行差1以内なら、第1・第2優先ともこれ以上改善できません。
  let bestRoute = greedyRoute(matches, 1);
  let bestEvaluation = evaluateRoute(bestRoute, matches);
  for (let attempt = 2; attempt <= GREEDY_ATTEMPTS; attempt += 1) {
    const candidateRoute = greedyRoute(matches, attempt);
    const candidateEvaluation = evaluateRoute(candidateRoute, matches);
    const isBetterRoute = compareRouteEvaluations(candidateEvaluation, bestEvaluation) < 0;
    if (isBetterRoute) {
      bestRoute = candidateRoute;
      bestEvaluation = candidateEvaluation;
    }

    const isIdealRoute = bestEvaluation.consecutiveCount === 0
      && bestEvaluation.peakProgressSpread <= 1;
    if (isIdealRoute) {
      return bestRoute;
    }
  }

  // 高速探索で理想形にならなかった中規模カードだけ、追加の深さ優先探索を行います。
  if (matches.length <= ZERO_PATH_SEARCH_MAX_MATCHES) {
    const idealRoute = findIdealBalancedZeroRoute(matches);
    if (idealRoute) {
      return idealRoute;
    }

    // 均等差1が不可能でも、連戦0の経路があるなら第1優先として必ず採用します。
    if (bestEvaluation.consecutiveCount > 0) {
      const zeroRoute = findZeroCostRoute(matches);
      if (zeroRoute) {
        const zeroEvaluation = evaluateRoute(zeroRoute, matches);
        const isBetterZeroRoute = compareRouteEvaluations(zeroEvaluation, bestEvaluation) < 0;
        if (isBetterZeroRoute) {
          return zeroRoute;
        }
      }
    }
  }

  return bestRoute;
}
