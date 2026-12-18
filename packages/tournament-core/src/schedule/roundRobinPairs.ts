import { PRELIMINARY_GROUPS } from "@shared/constants";
import type { PreliminaryGroupName, TournamentRecord } from "@shared/types";

export interface CandidateMatch {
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

export function indexPairKey(firstIndex: number, secondIndex: number): string {
  return firstIndex < secondIndex
    ? `${firstIndex}:${secondIndex}`
    : `${secondIndex}:${firstIndex}`;
}

function normalizedIndexPair(firstIndex: number, secondIndex: number): IndexPair {
  return firstIndex < secondIndex
    ? [firstIndex, secondIndex]
    : [secondIndex, firstIndex];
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
export function evenDeletionLayers(playerCount: number): IndexPair[][] {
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

export function buildMatches(tournament: TournamentRecord): CandidateMatch[] {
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
