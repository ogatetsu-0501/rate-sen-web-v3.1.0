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

const EXACT_SEARCH_MAX_MATCHES = 8;
const ZERO_PATH_SEARCH_MAX_MATCHES = 26;
const ZERO_PATH_TIME_LIMIT_MS = 750;
const GREEDY_ATTEMPTS = 160;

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

function buildMatches(tournament: TournamentRecord): CandidateMatch[] {
  const matches: CandidateMatch[] = [];
  for (const groupName of PRELIMINARY_GROUPS) {
    const playerIds = tournament["preliminary-groups"][groupName] ?? [];
    const isEightPlayerLeague = playerIds.length === 8;
    for (let firstIndex = 0; firstIndex < playerIds.length; firstIndex += 1) {
      for (
        let secondIndex = firstIndex + 1;
        secondIndex < playerIds.length;
        secondIndex += 1
      ) {
        const isExcludedPair = isEightPlayerLeague
          && firstIndex % 2 === 0
          && secondIndex === firstIndex + 1;
        if (isExcludedPair) {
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
  return route.map((value) => value.toString().padStart(3, "0")).join("-");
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

function disjointDegree(
  currentIndex: number,
  candidateIndexes: number[],
  matches: CandidateMatch[],
): number {
  return candidateIndexes.filter((candidateIndex) => {
    return candidateIndex !== currentIndex
      && areDisjoint(matches[currentIndex], matches[candidateIndex]);
  }).length;
}

function findZeroCostRoute(matches: CandidateMatch[]): number[] | null {
  const deadline = Date.now() + ZERO_PATH_TIME_LIMIT_MS;
  const allIndexes = matches.map((_, index) => index);
  const neighborIndexes = allIndexes.map((currentIndex) => {
    return allIndexes
      .filter((candidateIndex) => {
        return candidateIndex !== currentIndex
          && areDisjoint(matches[currentIndex], matches[candidateIndex]);
      })
      .sort((left, right) => {
        const degreeDifference = disjointDegree(left, allIndexes, matches)
          - disjointDegree(right, allIndexes, matches);
        return degreeDifference || left - right;
      });
  });
  const used = new Array(matches.length).fill(false) as boolean[];

  function search(route: number[]): number[] | null {
    if (Date.now() > deadline) {
      return null;
    }
    if (route.length === matches.length) {
      return [...route];
    }
    const previousIndex = route.at(-1);
    const candidates = previousIndex === undefined
      ? allIndexes
      : neighborIndexes[previousIndex];
    const remainingIndexes = allIndexes.filter((index) => !used[index]);
    const orderedCandidates = candidates
      .filter((index) => !used[index])
      .sort((left, right) => {
        const leftDegree = disjointDegree(left, remainingIndexes, matches);
        const rightDegree = disjointDegree(right, remainingIndexes, matches);
        return leftDegree - rightDegree || left - right;
      });

    for (const candidateIndex of orderedCandidates) {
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
    const candidates = disjointCandidates.length
      ? disjointCandidates
      : remainingIndexes;
    candidates.sort((left, right) => {
      const leftPenalty = areDisjoint(matches[currentIndex], matches[left]) ? 0 : 1;
      const rightPenalty = areDisjoint(matches[currentIndex], matches[right]) ? 0 : 1;
      if (leftPenalty !== rightPenalty) {
        return leftPenalty - rightPenalty;
      }
      const leftDegree = disjointDegree(left, remainingIndexes, matches);
      const rightDegree = disjointDegree(right, remainingIndexes, matches);
      if (leftDegree !== rightDegree) {
        return leftDegree - rightDegree;
      }
      return left - right;
    });

    const tiedCandidates = candidates.filter((candidateIndex) => {
      const firstCandidate = candidates[0];
      const firstPenalty = areDisjoint(matches[currentIndex], matches[firstCandidate]) ? 0 : 1;
      const candidatePenalty = areDisjoint(matches[currentIndex], matches[candidateIndex]) ? 0 : 1;
      const firstDegree = disjointDegree(firstCandidate, remainingIndexes, matches);
      const candidateDegree = disjointDegree(candidateIndex, remainingIndexes, matches);
      return candidatePenalty === firstPenalty && candidateDegree === firstDegree;
    });
    currentIndex = tiedCandidates[Math.floor(random() * tiedCandidates.length)];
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

function improveRoute(route: number[], matches: CandidateMatch[]): number[] {
  let bestRoute = [...route];
  let bestCost = routeCost(bestRoute, matches);
  let hasImprovement = true;

  while (hasImprovement && bestCost) {
    hasImprovement = false;
    for (let leftIndex = 0; leftIndex < bestRoute.length - 1; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < bestRoute.length; rightIndex += 1) {
        const candidateRoute = [...bestRoute];
        const temporaryValue = candidateRoute[leftIndex];
        candidateRoute[leftIndex] = candidateRoute[rightIndex];
        candidateRoute[rightIndex] = temporaryValue;
        const candidateCost = routeCost(candidateRoute, matches);
        if (candidateCost < bestCost) {
          bestRoute = candidateRoute;
          bestCost = candidateCost;
          hasImprovement = true;
        }
        if (!bestCost) {
          return bestRoute;
        }
      }
    }
  }
  return bestRoute;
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
    const candidateRoute = improveRoute(greedyRoute(matches, attempt), matches);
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
