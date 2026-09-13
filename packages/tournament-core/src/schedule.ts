import {
  PRELIMINARY_GROUPS,
  PRELIMINARY_ROUND,
} from "@shared/constants";
import type {
  MatchRecord,
  PreliminaryGroupName,
  ScheduledMatch,
  TournamentRecord,
} from "@shared/types";

interface CandidateMatch {
  "player-1-management-id": string;
  "player-2-management-id": string;
  "group-name": PreliminaryGroupName;
}

interface FactorVertex {
  key: string;
  rank: number;
  index: number | null;
}

type FactorPair = [FactorVertex, FactorVertex];
type IndexPair = [number, number];

const EXACT_SEARCH_MAX_MATCHES = 8;
const ZERO_PATH_SEARCH_MAX_MATCHES = 26;
const IDEAL_BALANCE_SEARCH_TIME_LIMIT_MS = 100;
const ZERO_PATH_TIME_LIMIT_MS = 500;
const GREEDY_ATTEMPTS = 32;

function indexPairKey(firstIndex: number, secondIndex: number): string {
  return firstIndex < secondIndex
    ? `${firstIndex}:${secondIndex}`
    : `${secondIndex}:${firstIndex}`;
}

function normalizedIndexPair(firstIndex: number, secondIndex: number): IndexPair {
  return firstIndex < secondIndex
    ? [firstIndex, secondIndex]
    : [secondIndex, firstIndex];
}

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

/** 予選結果を総当たり表の読み順（A-B, A-C, ...）へ並べます。 */
export function sortPreliminaryMatchesForEntry(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): MatchRecord[] {
  const groupIndexByName = new Map(
    PRELIMINARY_GROUPS.map((groupName, index) => [groupName, index]),
  );

  return matches
    .filter((match) => match["round-name"] === PRELIMINARY_ROUND)
    .sort((left, right) => {
      const leftGroupIndex = groupIndexByName.get(left["group-name"] as PreliminaryGroupName) ?? Number.MAX_SAFE_INTEGER;
      const rightGroupIndex = groupIndexByName.get(right["group-name"] as PreliminaryGroupName) ?? Number.MAX_SAFE_INTEGER;
      const groupDifference = leftGroupIndex - rightGroupIndex;
      if (groupDifference) {
        return groupDifference;
      }

      const groupName = left["group-name"] as PreliminaryGroupName;
      const playerIds = tournament["preliminary-groups"][groupName] ?? [];
      const leftIndexes = [
        playerIds.indexOf(left["player-1-management-id"]),
        playerIds.indexOf(left["player-2-management-id"]),
      ].sort((first, second) => first - second);
      const rightIndexes = [
        playerIds.indexOf(right["player-1-management-id"]),
        playerIds.indexOf(right["player-2-management-id"]),
      ].sort((first, second) => first - second);

      const firstPlayerDifference = leftIndexes[0] - rightIndexes[0];
      if (firstPlayerDifference) {
        return firstPlayerDifference;
      }
      const secondPlayerDifference = leftIndexes[1] - rightIndexes[1];
      if (secondPlayerDifference) {
        return secondPlayerDifference;
      }
      return left["match-order"] - right["match-order"];
    });
}

/** 予選は表順、決勝は生成順で、結果入力画面の並びを返します。 */
export function sortMatchesForResultEntry(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): MatchRecord[] {
  const preliminaryMatches = sortPreliminaryMatchesForEntry(tournament, matches);
  const finalsMatches = matches
    .filter((match) => match["round-name"] !== PRELIMINARY_ROUND)
    .sort((left, right) => left["match-order"] - right["match-order"]);
  return [...preliminaryMatches, ...finalsMatches];
}

/** 保存済み試合の次に入力する未入力試合を返します。 */
export function nextPendingResultMatch(
  tournament: TournamentRecord,
  matches: MatchRecord[],
  afterMatchId = "",
): MatchRecord | null {
  const orderedMatches = sortMatchesForResultEntry(tournament, matches);
  const afterMatchIndex = orderedMatches.findIndex((match) => {
    return match["match-id"] === afterMatchId;
  });
  const hasAfterMatch = afterMatchIndex >= 0;
  const nextMatches = hasAfterMatch
    ? orderedMatches.slice(afterMatchIndex + 1)
    : orderedMatches;
  return nextMatches.find((match) => match.status === "pending")
    ?? orderedMatches.find((match) => match.status === "pending")
    ?? null;
}

/** 偶数頂点の完全グラフを、重複しない完全マッチングへ再帰的に分解します。 */
function factorizeEvenVertices(
  vertices: FactorVertex[],
  dummyState: { value: number },
): FactorPair[][] {
  if (vertices.length === 2) {
    return [[[vertices[0], vertices[1]]]];
  }

  const halfSize = vertices.length / 2;
  const left = vertices.slice(0, halfSize);
  const right = vertices.slice(halfSize);
  const rounds: FactorPair[][] = [];

  if (halfSize % 2 === 0) {
    const leftRounds = factorizeEvenVertices(left, dummyState);
    const rightRounds = factorizeEvenVertices(right, dummyState);
    for (let roundIndex = 0; roundIndex < leftRounds.length; roundIndex += 1) {
      rounds.push([...leftRounds[roundIndex], ...rightRounds[roundIndex]]);
    }

    // 内部対戦を使い切った後は、左右のブロック間を巡回して全カードを埋めます。
    for (let shift = 0; shift < halfSize; shift += 1) {
      const crossRound: FactorPair[] = [];
      for (let index = 0; index < halfSize; index += 1) {
        crossRound.push([left[index], right[(index + shift) % halfSize]]);
      }
      rounds.push(crossRound);
    }
    return rounds;
  }

  // 半分が奇数のときは各側へ仮想選手を1人置き、近い境界同士を優先して結合します。
  const boundaryRank = (left.at(-1)?.rank ?? 0) + 0.5;
  dummyState.value += 1;
  const leftDummy: FactorVertex = {
    key: `dummy-left-${dummyState.value}`,
    rank: boundaryRank,
    index: null,
  };
  dummyState.value += 1;
  const rightDummy: FactorVertex = {
    key: `dummy-right-${dummyState.value}`,
    rank: boundaryRank,
    index: null,
  };
  const leftRounds = factorizeEvenVertices([...left, leftDummy], dummyState);
  const rightRounds = factorizeEvenVertices([rightDummy, ...right], dummyState);

  function nearFactorsByUnmatchedVertex(
    factorRounds: FactorPair[][],
    dummy: FactorVertex,
  ): Map<string, { unmatched: FactorVertex; pairs: FactorPair[] }> {
    const values = new Map<string, { unmatched: FactorVertex; pairs: FactorPair[] }>();
    for (const factorRound of factorRounds) {
      let unmatched: FactorVertex | null = null;
      const pairs: FactorPair[] = [];
      for (const pair of factorRound) {
        if (pair[0].key === dummy.key) {
          unmatched = pair[1];
          continue;
        }
        if (pair[1].key === dummy.key) {
          unmatched = pair[0];
          continue;
        }
        pairs.push(pair);
      }
      if (!unmatched) {
        throw new Error("予選カードの均等分解に失敗しました。");
      }
      values.set(unmatched.key, { unmatched, pairs });
    }
    return values;
  }

  const leftNearFactors = nearFactorsByUnmatchedVertex(leftRounds, leftDummy);
  const rightNearFactors = nearFactorsByUnmatchedVertex(rightRounds, rightDummy);
  const leftBoundaryOrder = [...left].sort((first, second) => second.rank - first.rank);
  const rightBoundaryOrder = [...right].sort((first, second) => first.rank - second.rank);
  const baseRightIndexByLeftKey = new Map<string, number>();

  for (let index = 0; index < halfSize; index += 1) {
    const leftVertex = leftBoundaryOrder[index];
    const rightVertex = rightBoundaryOrder[index];
    const leftNearFactor = leftNearFactors.get(leftVertex.key);
    const rightNearFactor = rightNearFactors.get(rightVertex.key);
    if (!leftNearFactor || !rightNearFactor) {
      throw new Error("予選カードの境界分解に失敗しました。");
    }
    rounds.push([
      ...leftNearFactor.pairs,
      ...rightNearFactor.pairs,
      [leftVertex, rightVertex],
    ]);
    baseRightIndexByLeftKey.set(
      leftVertex.key,
      right.findIndex((candidate) => candidate.key === rightVertex.key),
    );
  }

  // 上で使用した境界マッチング以外の左右カードを巡回して埋めます。
  for (let shift = 1; shift < halfSize; shift += 1) {
    const crossRound: FactorPair[] = [];
    for (let index = 0; index < halfSize; index += 1) {
      const leftVertex = left[index];
      const baseRightIndex = baseRightIndexByLeftKey.get(leftVertex.key);
      if (baseRightIndex === undefined) {
        throw new Error("予選カードの交差分解に失敗しました。");
      }
      crossRound.push([
        leftVertex,
        right[(baseRightIndex + shift) % halfSize],
      ]);
    }
    rounds.push(crossRound);
  }
  return rounds;
}

function factorRoundScore(round: IndexPair[]): number[] {
  return round
    .map(([firstIndex, secondIndex]) => Math.abs(firstIndex - secondIndex))
    .sort((left, right) => right - left);
}

function compareDeletionLayers(left: IndexPair[], right: IndexPair[]): number {
  const leftScore = factorRoundScore(left);
  const rightScore = factorRoundScore(right);
  for (let index = 0; index < leftScore.length; index += 1) {
    const difference = leftScore[index] - rightScore[index];
    if (difference) {
      return difference;
    }
  }
  const leftKey = left.map(([first, second]) => indexPairKey(first, second)).sort().join("|");
  const rightKey = right.map(([first, second]) => indexPairKey(first, second)).sort().join("|");
  return leftKey.localeCompare(rightKey);
}

/** 偶数人数は、1レイヤーで全員からちょうど1試合ずつ削除できます。 */
function evenDeletionLayers(playerCount: number): IndexPair[][] {
  const vertices = Array.from({ length: playerCount }, (_, index): FactorVertex => ({
    key: `player-${index}`,
    rank: index,
    index,
  }));
  const factorRounds = factorizeEvenVertices(vertices, { value: 0 });
  const layers = factorRounds.map((factorRound) => {
    return factorRound.map((pair): IndexPair => {
      const firstIndex = pair[0].index;
      const secondIndex = pair[1].index;
      if (firstIndex === null || secondIndex === null) {
        throw new Error("予選カードに仮想選手が残っています。");
      }
      return normalizedIndexPair(firstIndex, secondIndex);
    });
  });
  return layers.sort(compareDeletionLayers);
}

/**
 * 奇数人数はWalecki分解で完全グラフをハミルトン閉路へ分解します。
 * 1レイヤーで全員からちょうど2試合ずつ削除できます。
 */
function oddDeletionLayers(playerCount: number): IndexPair[][] {
  const half = (playerCount - 1) / 2;
  const infinity = -1;
  const baseTokens: number[] = [infinity];
  for (let index = 0; index < half; index += 1) {
    baseTokens.push(index, playerCount - 2 - index);
  }

  // 最初の閉路が 1-2-4-6-...-最下位-...-5-3-1 になるよう順位を割り当てます。
  const desiredRanks = [
    0,
    ...Array.from({ length: half }, (_, index) => index * 2 + 1),
    playerCount - 1,
    ...Array.from(
      { length: Math.max(0, half - 1) },
      (_, index) => playerCount - 3 - index * 2,
    ),
  ];
  const rankByToken = new Map(
    baseTokens.map((token, index) => [token, desiredRanks[index]]),
  );
  const layers: IndexPair[][] = [];

  for (let shift = 0; shift < half; shift += 1) {
    const cycle = baseTokens.map((token) => {
      const shiftedToken = token === infinity
        ? infinity
        : (token + shift) % (playerCount - 1);
      const rank = rankByToken.get(shiftedToken);
      if (rank === undefined) {
        throw new Error("奇数人数の予選カード分解に失敗しました。");
      }
      return rank;
    });
    const layer: IndexPair[] = [];
    for (let index = 0; index < cycle.length; index += 1) {
      layer.push(normalizedIndexPair(cycle[index], cycle[(index + 1) % cycle.length]));
    }
    layers.push(layer);
  }
  return layers.sort(compareDeletionLayers);
}

/**
 * 完全総当たりから削除するカードを返します。
 * レイヤー単位で全員の削除数を揃え、順位差の小さいレイヤーから採用します。
 */
export function excludedPreliminaryPairKeys(
  playerCount: number,
  matchCount: number,
): Set<string> {
  const maxMatchCount = playerCount - 1;
  const deleteCount = maxMatchCount - matchCount;
  const isInvalidCount = matchCount < 1
    || matchCount > maxMatchCount
    || (playerCount * matchCount) % 2 !== 0;
  if (isInvalidCount) {
    throw new Error("この人数では指定した予選試合数を全員同数にできません。");
  }
  if (!deleteCount) {
    return new Set();
  }

  const layers = playerCount % 2 === 0
    ? evenDeletionLayers(playerCount)
    : oddDeletionLayers(playerCount);
  const layerCount = playerCount % 2 === 0
    ? deleteCount
    : deleteCount / 2;
  const excludedKeys = new Set<string>();
  for (const layer of layers.slice(0, layerCount)) {
    for (const [firstIndex, secondIndex] of layer) {
      excludedKeys.add(indexPairKey(firstIndex, secondIndex));
    }
  }
  return excludedKeys;
}

function buildMatches(tournament: TournamentRecord): CandidateMatch[] {
  const matches: CandidateMatch[] = [];
  for (const groupName of PRELIMINARY_GROUPS) {
    const playerIds = tournament["preliminary-groups"][groupName] ?? [];
    if (!playerIds.length) {
      continue;
    }
    const excludedKeys = excludedPreliminaryPairKeys(
      playerIds.length,
      tournament["preliminary-match-counts-by-league-size"]?.[`size-${playerIds.length}`]
        ?? tournament["preliminary-match-count"],
    );
    for (let firstIndex = 0; firstIndex < playerIds.length; firstIndex += 1) {
      for (let secondIndex = firstIndex + 1; secondIndex < playerIds.length; secondIndex += 1) {
        if (excludedKeys.has(indexPairKey(firstIndex, secondIndex))) {
          continue;
        }
        matches.push({
          "player-1-management-id": playerIds[firstIndex],
          "player-2-management-id": playerIds[secondIndex],
          "group-name": groupName,
        });
      }
    }
  }
  return matches;
}

function areDisjoint(firstMatch: CandidateMatch, secondMatch: CandidateMatch): boolean {
  return !sharedPlayerIds(firstMatch, secondMatch).length;
}

function routeKey(route: number[]): string {
  return route.map((value) => value.toString().padStart(4, "0")).join("-");
}

interface RouteEvaluation {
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
function playerIdsInMatches(matches: CandidateMatch[]): string[] {
  const playerIds = new Set<string>();
  for (const match of matches) {
    playerIds.add(match["player-1-management-id"]);
    playerIds.add(match["player-2-management-id"]);
  }
  return [...playerIds];
}

/** 対戦1件を消化試合数へ加算・減算します。探索のバックトラックでも共用します。 */
function updatePlayedCounts(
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
function currentProgressState(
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
function progressMetricsAfterMatch(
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
function evaluateRoute(route: number[], matches: CandidateMatch[]): RouteEvaluation {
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
function compareRouteEvaluations(left: RouteEvaluation, right: RouteEvaluation): number {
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
function exactBestRoute(matches: CandidateMatch[]): number[] {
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
function findIdealBalancedZeroRoute(matches: CandidateMatch[]): number[] | null {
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

function findZeroCostRoute(matches: CandidateMatch[]): number[] | null {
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

function optimizedRoute(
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

/** 予選カードをグループごとに最適化し、各グループの対戦番号を1から振ります。 */
export function buildOptimizedPreliminarySchedule(
  tournament: TournamentRecord,
): ScheduledMatch[] {
  const matches = buildMatches(tournament);
  const scheduledMatches: ScheduledMatch[] = [];

  for (const groupName of PRELIMINARY_GROUPS) {
    const groupMatches = matches.filter((match) => match["group-name"] === groupName);
    const playerIds = tournament["preliminary-groups"][groupName] ?? [];
    const matchCount = tournament["preliminary-match-counts-by-league-size"]?.[`size-${playerIds.length}`]
      ?? tournament["preliminary-match-count"];
    const route = optimizedRoute(groupMatches, playerIds, matchCount);
    const scheduledGroupMatches: ScheduledMatch[] = route.map((matchIndex, index) => ({
      ...groupMatches[matchIndex],
      "round-name": PRELIMINARY_ROUND,
      "match-order": index + 1,
    }));
    scheduledMatches.push(...scheduledGroupMatches);
  }

  return scheduledMatches;
}
