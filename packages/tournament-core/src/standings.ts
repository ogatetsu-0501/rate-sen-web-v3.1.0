import { PRELIMINARY_GROUPS, PRELIMINARY_ROUND } from "@shared/constants";
import type {
  MatchRecord,
  PreliminaryGroupName,
  TournamentRecord,
} from "@shared/types";
import { buildPreliminarySchedule } from "./league";

export interface GroupStanding {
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

/** 勝数→得失点差→合計得点→じゃんけん順で予選順位を計算します。 */
export function calculateGroupStandings(
  tournament: TournamentRecord,
  matches: MatchRecord[],
  groupName: PreliminaryGroupName,
): GroupStanding[] {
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

  for (const match of completedPreliminaryMatches(matches, groupName)) {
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

  const tiedGroups = new Map<string, GroupStanding[]>();
  for (const standing of standingsByPlayer.values()) {
    const tieKey = [
      standing.wins,
      standing["point-difference"],
      standing["points-for"],
    ].join(":");
    const tiedStandings = tiedGroups.get(tieKey) ?? [];
    tiedStandings.push(standing);
    tiedGroups.set(tieKey, tiedStandings);
  }

  const jankenOrder = tournament["group-janken-orders"][groupName] ?? [];
  const jankenPosition = new Map(
    jankenOrder.map((playerId, index) => [playerId, index]),
  );
  for (const tiedStandings of tiedGroups.values()) {
    if (tiedStandings.length <= 1) {
      continue;
    }
    for (const standing of tiedStandings) {
      standing["needs-janken"] = !jankenPosition.has(standing["management-id"]);
    }
  }

  const largePosition = standingsByPlayer.size + 1;
  const sortedStandings = [...standingsByPlayer.values()].sort((left, right) => {
    const winsDifference = right.wins - left.wins;
    if (winsDifference) {
      return winsDifference;
    }
    const pointDifference = right["point-difference"] - left["point-difference"];
    if (pointDifference) {
      return pointDifference;
    }
    const pointsForDifference = right["points-for"] - left["points-for"];
    if (pointsForDifference) {
      return pointsForDifference;
    }
    const jankenDifference = (
      (jankenPosition.get(left["management-id"]) ?? largePosition)
      - (jankenPosition.get(right["management-id"]) ?? largePosition)
    );
    if (jankenDifference) {
      return jankenDifference;
    }
    return left["management-id"].localeCompare(right["management-id"]);
  });
  sortedStandings.forEach((standing, index) => {
    standing.rank = index + 1;
  });
  return sortedStandings;
}

/** じゃんけん順の入力が必要なグループと選手を返します。 */
export function unresolvedJankenGroups(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): Partial<Record<PreliminaryGroupName, string[]>> {
  const unresolved: Partial<Record<PreliminaryGroupName, string[]>> = {};
  for (const groupName of PRELIMINARY_GROUPS) {
    const playerIds = calculateGroupStandings(tournament, matches, groupName)
      .filter((standing) => standing["needs-janken"])
      .map((standing) => standing["management-id"]);
    if (playerIds.length) {
      unresolved[groupName] = playerIds;
    }
  }
  return unresolved;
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
