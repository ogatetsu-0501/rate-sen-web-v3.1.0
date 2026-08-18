import { describe, expect, it } from "vitest";
import { PRELIMINARY_ROUND } from "@shared/constants";
import type { MatchRecord, ScheduledMatch, TournamentRecord } from "@shared/types";
import {
  buildPreliminarySchedule,
  consecutiveMatchCount,
  nextPendingResultMatch,
  sortMatchesForResultEntry,
  sortPreliminaryMatchesForEntry,
} from "@core/index";


function asMatchRecord(match: ScheduledMatch, index: number): MatchRecord {
  return {
    "match-id": `match-${index + 1}`,
    "player-1-management-id": match["player-1-management-id"],
    "player-2-management-id": match["player-2-management-id"],
    "player-1-score": null,
    "player-2-score": null,
    "round-name": match["round-name"],
    "group-name": match["group-name"],
    "is-forfeit": false,
    "match-order": match["match-order"],
    status: "pending",
    "created-at": "2026-08-07T00:00:00Z",
    "updated-at": "2026-08-07T00:00:00Z",
  };
}

function tournamentWithPlayers(playerCount: number): TournamentRecord {
  const playerIds = Array.from(
    { length: playerCount },
    (_, index) => String(index + 1).padStart(4, "0"),
  );
  return {
    "tournament-id": `test-${playerCount}`,
    "tournament-name": "テスト",
    "held-on": "2026-08-07",
    "participant-ids": playerIds,
    "preliminary-groups": { A: playerIds },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": "2026-08-07T00:00:00Z",
    "updated-at": "2026-08-07T00:00:00Z",
    revision: 1,
  };
}

describe("buildPreliminarySchedule", () => {
  for (const playerCount of [4, 5, 6, 7, 8]) {
    it(`${playerCount}人リーグのカードを過不足なく生成する`, () => {
      const tournament = tournamentWithPlayers(playerCount);
      const schedule = buildPreliminarySchedule(tournament);
      const expectedCount = playerCount === 8
        ? 24
        : playerCount * (playerCount - 1) / 2;
      expect(schedule).toHaveLength(expectedCount);
      expect(schedule.every((match) => match["round-name"] === PRELIMINARY_ROUND)).toBe(true);
      const pairKeys = schedule.map((match) => [
        match["player-1-management-id"],
        match["player-2-management-id"],
      ].sort().join(":"));
      expect(new Set(pairKeys).size).toBe(expectedCount);
      expect(schedule.map((match) => match["match-order"]))
        .toEqual(Array.from({ length: expectedCount }, (_, index) => index + 1));
    });
  }

  it("4人は避けられない連戦を最小の2回に抑える", () => {
    const schedule = buildPreliminarySchedule(tournamentWithPlayers(4));
    expect(consecutiveMatchCount(schedule)).toBe(2);
  });

  for (const playerCount of [5, 6, 7, 8]) {
    it(`${playerCount}人では連戦を発生させない`, () => {
      const schedule = buildPreliminarySchedule(tournamentWithPlayers(playerCount));
      expect(consecutiveMatchCount(schedule)).toBe(0);
    });
  }
  it("24人・8人×3リーグでも72カードを連戦0回で生成する", () => {
    const playerIds = Array.from(
      { length: 24 },
      (_, index) => String(index + 1).padStart(4, "0"),
    );
    const tournament = tournamentWithPlayers(24);
    tournament["preliminary-groups"] = {
      A: playerIds.slice(0, 8),
      B: playerIds.slice(8, 16),
      C: playerIds.slice(16, 24),
    };
    const schedule = buildPreliminarySchedule(tournament);
    expect(schedule).toHaveLength(72);
    expect(consecutiveMatchCount(schedule)).toBe(0);
    const pairKeys = schedule.map((match) => [
      match["group-name"],
      match["player-1-management-id"],
      match["player-2-management-id"],
    ].join(":"));
    expect(new Set(pairKeys).size).toBe(72);
  });

  it("複数グループでは対戦番号を各グループごとに1から振る", () => {
    const playerIds = Array.from(
      { length: 12 },
      (_, index) => String(index + 1).padStart(4, "0"),
    );
    const tournament = tournamentWithPlayers(12);
    tournament["preliminary-groups"] = {
      A: playerIds.slice(0, 4),
      B: playerIds.slice(4, 8),
      C: playerIds.slice(8, 12),
    };
    const schedule = buildPreliminarySchedule(tournament);

    for (const groupName of ["A", "B", "C"] as const) {
      const groupOrders = schedule
        .filter((match) => match["group-name"] === groupName)
        .map((match) => match["match-order"]);
      expect(groupOrders).toEqual([1, 2, 3, 4, 5, 6]);
    }
  });

});

describe("sortPreliminaryMatchesForEntry", () => {
  it("対戦順に関係なくA-B, A-C, A-D, B-C, B-D, C-Dの表順へ並べる", () => {
    const tournament = tournamentWithPlayers(4);
    const schedule = buildPreliminarySchedule(tournament);
    const matches = schedule.map(asMatchRecord);
    const orderedMatches = sortPreliminaryMatchesForEntry(tournament, matches);
    const pairKeys = orderedMatches.map((match) => [
      match["player-1-management-id"],
      match["player-2-management-id"],
    ].sort().join(":"));

    expect(pairKeys).toEqual([
      "0001:0002",
      "0001:0003",
      "0001:0004",
      "0002:0003",
      "0002:0004",
      "0003:0004",
    ]);
  });

  it("8人リーグでは除外カードを含めず24試合を表順へ並べる", () => {
    const tournament = tournamentWithPlayers(8);
    const schedule = buildPreliminarySchedule(tournament);
    const orderedMatches = sortPreliminaryMatchesForEntry(
      tournament,
      schedule.map(asMatchRecord),
    );
    const pairKeys = orderedMatches.map((match) => [
      match["player-1-management-id"],
      match["player-2-management-id"],
    ].sort().join(":"));

    expect(orderedMatches).toHaveLength(24);
    expect(pairKeys).not.toContain("0001:0002");
    expect(pairKeys).not.toContain("0003:0004");
    expect(pairKeys).not.toContain("0005:0006");
    expect(pairKeys).not.toContain("0007:0008");
    expect(pairKeys.at(0)).toBe("0001:0003");
  });
  it("予選の後に生成された決勝カードは表順の後ろへ並べる", () => {
    const tournament = tournamentWithPlayers(4);
    const preliminaryMatches = buildPreliminarySchedule(tournament).map(asMatchRecord);
    const finalMatch: MatchRecord = {
      ...preliminaryMatches[0],
      "match-id": "semifinal-1",
      "round-name": "準決勝",
      "group-name": "",
      "match-order": 7,
      status: "pending",
    };
    const orderedMatches = sortMatchesForResultEntry(
      tournament,
      [...preliminaryMatches, finalMatch],
    );

    expect(orderedMatches.at(-1)?.["match-id"]).toBe("semifinal-1");
  });

  it("保存した試合の次にある未入力試合を返す", () => {
    const tournament = tournamentWithPlayers(4);
    const preliminaryMatches = buildPreliminarySchedule(tournament).map(asMatchRecord);
    const orderedMatches = sortPreliminaryMatchesForEntry(tournament, preliminaryMatches);
    const completedFirstMatch: MatchRecord = {
      ...orderedMatches[0],
      status: "completed",
      "player-1-score": 4,
      "player-2-score": 0,
    };
    const matches = preliminaryMatches.map((match) => {
      return match["match-id"] === completedFirstMatch["match-id"]
        ? completedFirstMatch
        : match;
    });
    const nextMatch = nextPendingResultMatch(
      tournament,
      matches,
      completedFirstMatch["match-id"],
    );
    const nextPair = [
      nextMatch?.["player-1-management-id"],
      nextMatch?.["player-2-management-id"],
    ].sort().join(":");

    expect(nextPair).toBe("0001:0003");
  });

});

