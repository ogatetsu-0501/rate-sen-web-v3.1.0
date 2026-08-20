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
      tournament["preliminary-match-count"],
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

function exactBestRoute(matches: CandidateMatch[]): number[] {
  const used = new Array(matches.length).fill(false) as boolean[];
  let bestRoute: number[] = [];
  let bestCost = Number.POSITIVE_INFINITY;

  function search(route: number[], cost: number): void {
    if (cost > bestCost) {
      return;
    }
    if (route.length === matches.length) {
      const isBetterCost = cost < bestCost;
      const isSameCostBetterOrder = cost === bestCost
        && routeKey(route) < routeKey(bestRoute);
      if (isBetterCost || isSameCostBetterOrder) {
        bestCost = cost;
        bestRoute = [...route];
      }
      return;
    }

    for (let index = 0; index < matches.length; index += 1) {
      if (used[index]) {
        continue;
      }
      const previousIndex = route.at(-1);
      const additionalCost = previousIndex === undefined
        || areDisjoint(matches[previousIndex], matches[index])
        ? 0
        : 1;
      used[index] = true;
      route.push(index);
      search(route, cost + additionalCost);
      route.pop();
      used[index] = false;
      if (!bestCost) {
        return;
      }
    }
  }

  search([], 0);
  return bestRoute;
}

function findZeroCostRoute(matches: CandidateMatch[]): number[] | null {
  const deadline = Date.now() + ZERO_PATH_TIME_LIMIT_MS;
  const allIndexes = matches.map((_, index) => index);
  const used = new Array(matches.length).fill(false) as boolean[];

  function search(route: number[]): number[] | null {
    if (Date.now() > deadline) {
      return null;
    }
    if (route.length === matches.length) {
      return [...route];
    }
    const previousIndex = route.at(-1);
    const candidates = allIndexes.filter((index) => {
      if (used[index]) {
        return false;
      }
      return previousIndex === undefined || areDisjoint(matches[previousIndex], matches[index]);
    });
    for (const candidateIndex of candidates) {
      used[candidateIndex] = true;
      route.push(candidateIndex);
      const result = search(route);
      if (result) {
        return result;
      }
      route.pop();
      used[candidateIndex] = false;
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

/** 大人数でも重くならないよう、連戦しない候補を優先するO(M²)の探索を行います。 */
function greedyRoute(matches: CandidateMatch[], seed: number): number[] {
  const random = xorshift(seed);
  const remaining = new Set(matches.map((_, index) => index));
  const route: number[] = [];
  let currentIndex = Math.floor(random() * matches.length);

  while (remaining.size) {
    if (!remaining.has(currentIndex)) {
      currentIndex = [...remaining][0];
    }
    route.push(currentIndex);
    remaining.delete(currentIndex);
    if (!remaining.size) {
      break;
    }

    const remainingIndexes = [...remaining];
    const disjointCandidates = remainingIndexes.filter((candidateIndex) => {
      return areDisjoint(matches[currentIndex], matches[candidateIndex]);
    });
    const candidates = disjointCandidates.length ? disjointCandidates : remainingIndexes;
    currentIndex = candidates[Math.floor(random() * candidates.length)];
  }
  return route;
}

function routeCost(route: number[], matches: CandidateMatch[]): number {
  let cost = 0;
  for (let index = 0; index < route.length - 1; index += 1) {
    if (!areDisjoint(matches[route[index]], matches[route[index + 1]])) {
      cost += 1;
    }
  }
  return cost;
}

function optimizedRoute(matches: CandidateMatch[]): number[] {
  if (matches.length <= 1) {
    return matches.map((_, index) => index);
  }
  if (matches.length <= EXACT_SEARCH_MAX_MATCHES) {
    return exactBestRoute(matches);
  }
  if (matches.length <= ZERO_PATH_SEARCH_MAX_MATCHES) {
    const zeroRoute = findZeroCostRoute(matches);
    if (zeroRoute) {
      return zeroRoute;
    }
  }

  let bestRoute = greedyRoute(matches, 1);
  let bestCost = routeCost(bestRoute, matches);
  for (let attempt = 2; attempt <= GREEDY_ATTEMPTS && bestCost; attempt += 1) {
    const candidateRoute = greedyRoute(matches, attempt);
    const candidateCost = routeCost(candidateRoute, matches);
    const isBetterCost = candidateCost < bestCost;
    const isSameCostBetterOrder = candidateCost === bestCost
      && routeKey(candidateRoute) < routeKey(bestRoute);
    if (isBetterCost || isSameCostBetterOrder) {
      bestRoute = candidateRoute;
      bestCost = candidateCost;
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
    const route = optimizedRoute(groupMatches);
    const scheduledGroupMatches: ScheduledMatch[] = route.map((matchIndex, index) => ({
      ...groupMatches[matchIndex],
      "round-name": PRELIMINARY_ROUND,
      "match-order": index + 1,
    }));
    scheduledMatches.push(...scheduledGroupMatches);
  }

  return scheduledMatches;
}
