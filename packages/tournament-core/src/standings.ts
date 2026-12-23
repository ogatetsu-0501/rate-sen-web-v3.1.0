import { PRELIMINARY_GROUPS, PRELIMINARY_ROUND } from "@shared/constants";
import type {
  MatchRecord,
  PreliminaryGroupName,
  TournamentRecord,
} from "@shared/types";
import { buildPreliminarySchedule } from "./schedule";

interface GroupStanding {
  "management-id": string;
  wins: number;
  losses: number;
  "points-for": number;
  "points-against": number;
  "point-difference": number;
  rank: number;
  "needs-janken": boolean;
}

function completedPreliminaryMatches(
  matches: MatchRecord[],
  groupName: PreliminaryGroupName,
): MatchRecord[] {
  return matches.filter((match) => {
    const isSameGroup = match["group-name"] === groupName;
    const isPreliminary = match["round-name"] === PRELIMINARY_ROUND;
    return isSameGroup && isPreliminary && match.status === "completed";
  });
}

interface MiniStanding {
  wins: number;
  pointDifference: number;
  pointsFor: number;
}

function partitionRanked<T>(values: T[], valueOf: (value: T) => number): T[][] {
  const groups = new Map<number, T[]>();
  for (const value of values) {
    const key = valueOf(value);
    const group = groups.get(key) ?? [];
    group.push(value);
    groups.set(key, group);
  }
  return [...groups.entries()].sort(([left], [right]) => right - left).map(([, group]) => group);
}

/** 同率者間の集計は、再判定する部分集合の中だけで毎回作り直す。 */
function miniStandings(standings: GroupStanding[], matches: MatchRecord[]): Map<string, MiniStanding> {
  const result = new Map<string, MiniStanding>(standings.map(standing => [
    standing["management-id"], { wins: 0, pointDifference: 0, pointsFor: 0 },
  ]));
  for (const match of matches) {
    const left = result.get(match["player-1-management-id"]);
    const right = result.get(match["player-2-management-id"]);
    if (!left || !right) continue;
    const leftScore = match["player-1-score"] ?? 0;
    const rightScore = match["player-2-score"] ?? 0;
    left.pointsFor += leftScore;
    right.pointsFor += rightScore;
    left.pointDifference += leftScore - rightScore;
    right.pointDifference += rightScore - leftScore;
    if (leftScore > rightScore) left.wins += 1;
    else right.wins += 1;
  }
  return result;
}

/** 全試合の3項目が同率の選手だけを、同率者間の3項目で再帰的に分ける。 */
function resolveTiedGroup(
  standings: GroupStanding[],
  matches: MatchRecord[],
  jankenPosition: ReadonlyMap<string, number>,
  unresolved: string[][],
): GroupStanding[] {
  if (standings.length <= 1) return standings;
  const mini = miniStandings(standings, matches);
  for (const criterion of ["wins", "pointDifference", "pointsFor"] as const) {
    const groups = partitionRanked(standings, standing => mini.get(standing["management-id"])![criterion]);
    if (groups.length > 1) {
      // 順位差が生まれたら次の判定項目へ進まず、分かれた各集合を勝利数から再判定する。
      return groups.flatMap(group => resolveTiedGroup(group, matches, jankenPosition, unresolved));
    }
  }
  // 3項目とも差がなければ再帰を打ち切る。じゃんけんはこの部分集合内でのみ適用する。
  const sorted = [...standings].sort((left, right) => {
    return (jankenPosition.get(left["management-id"]) ?? Number.MAX_SAFE_INTEGER)
      - (jankenPosition.get(right["management-id"]) ?? Number.MAX_SAFE_INTEGER)
      || left["management-id"].localeCompare(right["management-id"]);
  });
  if (sorted.some(standing => !jankenPosition.has(standing["management-id"]))) {
    for (const standing of sorted) standing["needs-janken"] = true;
    unresolved.push(sorted.map(standing => standing["management-id"]));
  }
  return sorted;
}

function resolveGroupStandings(
  tournament: TournamentRecord,
  matches: MatchRecord[],
  groupName: PreliminaryGroupName,
): { standings: GroupStanding[]; unresolved: string[][] } {
  const standingsByPlayer = new Map<string, GroupStanding>();
  for (const playerId of tournament["preliminary-groups"][groupName] ?? []) {
    standingsByPlayer.set(playerId, {
      "management-id": playerId,
      wins: 0,
      losses: 0,
      "points-for": 0,
      "points-against": 0,
      "point-difference": 0,
      rank: 0,
      "needs-janken": false,
    });
  }

  const completedMatches = completedPreliminaryMatches(matches, groupName);
  for (const match of completedMatches) {
    const player1Id = match["player-1-management-id"];
    const player2Id = match["player-2-management-id"];
    const player1Score = match["player-1-score"] ?? 0;
    const player2Score = match["player-2-score"] ?? 0;
    const player1 = standingsByPlayer.get(player1Id);
    const player2 = standingsByPlayer.get(player2Id);
    if (!player1 || !player2) {
      continue;
    }

    player1["points-for"] += player1Score;
    player1["points-against"] += player2Score;
    player2["points-for"] += player2Score;
    player2["points-against"] += player1Score;
    if (player1Score > player2Score) {
      player1.wins += 1;
      player2.losses += 1;
    } else {
      player2.wins += 1;
      player1.losses += 1;
    }
  }

  for (const standing of standingsByPlayer.values()) {
    standing["point-difference"] = (
      standing["points-for"] - standing["points-against"]
    );
  }

  const jankenOrder = tournament["group-janken-orders"][groupName] ?? [];
  const jankenPosition = new Map(jankenOrder.map((playerId, index) => [playerId, index]));
  const unresolved: string[][] = [];
  const globalGroups = partitionRanked([...standingsByPlayer.values()], standing => standing.wins)
    .flatMap(group => partitionRanked(group, standing => standing["point-difference"]))
    .flatMap(group => partitionRanked(group, standing => standing["points-for"]));
  const sortedStandings = globalGroups.flatMap(group => resolveTiedGroup(group, completedMatches, jankenPosition, unresolved));
  sortedStandings.forEach((standing, index) => {
    standing.rank = index + 1;
  });
  return { standings: sortedStandings, unresolved };
}

/** 全試合の勝数・得失点差・得点、同率者間の3項目（分割ごとに再判定）、じゃんけんの順。 */
export function calculateGroupStandings(
  tournament: TournamentRecord,
  matches: MatchRecord[],
  groupName: PreliminaryGroupName,
): GroupStanding[] {
  return resolveGroupStandings(tournament, matches, groupName).standings;
}

/** じゃんけんが必要な同率集合を個別に返す。別集合を混ぜて順位を変更しない。 */
export function unresolvedJankenTieGroups(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): Partial<Record<PreliminaryGroupName, string[][]>> {
  const unresolved: Partial<Record<PreliminaryGroupName, string[][]>> = {};
  for (const groupName of PRELIMINARY_GROUPS) {
    const groups = resolveGroupStandings(tournament, matches, groupName).unresolved;
    if (groups.length) unresolved[groupName] = groups;
  }
  return unresolved;
}

/** 既存の保存形式と互換の、リーグ別じゃんけん入力対象。 */
export function unresolvedJankenGroups(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): Partial<Record<PreliminaryGroupName, string[]>> {
  const groups = unresolvedJankenTieGroups(tournament, matches);
  return Object.fromEntries(Object.entries(groups).map(([groupName, ties]) => [groupName, ties.flat()]));
}

function countUnmatchedKeys(keys: ReadonlySet<string>, comparison: ReadonlySet<string>): number {
  let count = 0;
  for (const key of keys) {
    if (!comparison.has(key)) count++;
  }
  return count;
}

/** 自動作成した全予選カードが1回ずつ入力済みか検証します。 */
export function validatePreliminaryResultsComplete(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): void {
  const expectedKeys = new Set(
    buildPreliminarySchedule(tournament).map((match) => {
      const pair = [
        match["player-1-management-id"],
        match["player-2-management-id"],
      ].sort();
      return `${match["group-name"]}:${pair.join(":")}`;
    }),
  );
  const completedPreliminary = matches.filter((match) => {
    return match["round-name"] === PRELIMINARY_ROUND
      && match.status === "completed";
  });
  const actualKeys = completedPreliminary.map((match) => {
    const pair = [
      match["player-1-management-id"],
      match["player-2-management-id"],
    ].sort();
    return `${match["group-name"]}:${pair.join(":")}`;
  });
  const actualKeySet = new Set(actualKeys);
  if (actualKeys.length !== actualKeySet.size) {
    throw new Error("同じ予選カードが複数登録されています。");
  }
  const unexpectedCount = countUnmatchedKeys(actualKeySet, expectedKeys);
  if (unexpectedCount) {
    throw new Error(`予選の組み合わせに含まれない結果が${unexpectedCount}件あります。`);
  }
  const missingCount = countUnmatchedKeys(expectedKeys, actualKeySet);
  if (missingCount) {
    throw new Error(`未入力の予選結果が${missingCount}試合あります。`);
  }
}

/** 全グループの確定順位を作ります。 */
export function buildConfirmedPreliminaryRankings(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): Partial<Record<PreliminaryGroupName, string[]>> {
  validatePreliminaryResultsComplete(tournament, matches);
  const unresolved = unresolvedJankenGroups(tournament, matches);
  if (Object.keys(unresolved).length) {
    throw new Error("完全同率の選手について、じゃんけん後の順を入力してください。");
  }

  const rankings: Partial<Record<PreliminaryGroupName, string[]>> = {};
  for (const groupName of PRELIMINARY_GROUPS) {
    const groupPlayers = tournament["preliminary-groups"][groupName] ?? [];
    if (!groupPlayers.length) {
      continue;
    }
    rankings[groupName] = calculateGroupStandings(tournament, matches, groupName)
      .map((standing) => standing["management-id"]);
  }
  return rankings;
}
