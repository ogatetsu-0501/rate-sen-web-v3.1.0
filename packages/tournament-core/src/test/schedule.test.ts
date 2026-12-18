import { describe, expect, it } from "vitest";
import type { MatchRecord, ScheduledMatch, TournamentRecord } from "@shared/types";
import {
  availablePreliminaryMatchCounts,
  buildPreliminarySchedule,
  consecutiveMatchCount,
  excludedPreliminaryPairKeys,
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
    "created-at": "2026-08-19T00:00:00Z",
    "updated-at": "2026-08-19T00:00:00Z",
  };
}

function tournamentWithPlayers(
  playerCount: number,
  matchCount = playerCount - 1,
): TournamentRecord {
  const playerIds = Array.from(
    { length: playerCount },
    (_, index) => String(index + 1).padStart(4, "0"),
  );
  return {
    "tournament-id": `test-${playerCount}-${matchCount}`,
    "tournament-name": "テスト",
    "held-on": "2026-08-19",
    "participant-ids": playerIds,
    "preliminary-league-count": 1,
    "preliminary-match-count": matchCount,
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: playerIds },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": "2026-08-19T00:00:00Z",
    "updated-at": "2026-08-19T00:00:00Z",
    revision: 1,
  };
}

function pairKey(firstId: string, secondId: string): string {
  return [firstId, secondId].sort().join(":");
}

/** 対戦順を先頭から消化したとき、選手間の消化試合数差が最大いくつになるか返します。 */
function maximumProgressMatchCountSpread(schedule: ScheduledMatch[]): number {
  const playerIds = new Set<string>();
  for (const match of schedule) {
    playerIds.add(match["player-1-management-id"]);
    playerIds.add(match["player-2-management-id"]);
  }

  const counts = new Map([...playerIds].map((playerId) => [playerId, 0]));
  let maximumSpread = 0;
  for (const match of schedule) {
    const matchPlayerIds = [
      match["player-1-management-id"],
      match["player-2-management-id"],
    ];
    for (const playerId of matchPlayerIds) {
      counts.set(playerId, (counts.get(playerId) ?? 0) + 1);
    }

    const values = [...counts.values()];
    const spread = Math.max(...values) - Math.min(...values);
    maximumSpread = Math.max(maximumSpread, spread);
  }
  return maximumSpread;
}

describe("buildPreliminarySchedule", () => {
  // 人数別に検査を分け、カバレッジ計測中でもどの人数で詰まったか特定できるようにする。
  it.each(Array.from({ length: 29 }, (_, index) => index + 2))("%i人の全選択可能nで全員の試合数を完全に揃える", (playerCount) => {
    const matchCounts = availablePreliminaryMatchCounts(playerCount, 1);
    for (const matchCount of matchCounts) {
      const tournament = tournamentWithPlayers(playerCount, matchCount);
      const schedule = buildPreliminarySchedule(tournament);
      const expectedMatchCount = playerCount * matchCount / 2;
      const counts = new Map<string, number>();
      const pairKeys = new Set<string>();

      for (const match of schedule) {
        const player1Id = match["player-1-management-id"];
        const player2Id = match["player-2-management-id"];
        counts.set(player1Id, (counts.get(player1Id) ?? 0) + 1);
        counts.set(player2Id, (counts.get(player2Id) ?? 0) + 1);
        pairKeys.add(pairKey(player1Id, player2Id));
      }

      expect(schedule).toHaveLength(expectedMatchCount);
      expect(pairKeys.size).toBe(expectedMatchCount);
      expect([...counts.values()]).toHaveLength(playerCount);
      expect([...counts.values()].every((count) => count === matchCount)).toBe(true);
    }
  }, 20_000);

  it("8人では近い実力のカードを指定順で削る", () => {
    const firstLayer = excludedPreliminaryPairKeys(8, 6);
    expect(firstLayer).toEqual(new Set(["0:1", "2:3", "4:5", "6:7"]));

    const secondLayer = excludedPreliminaryPairKeys(8, 5);
    for (const key of ["0:1", "2:3", "4:5", "6:7", "0:2", "1:3", "4:6", "5:7"]) {
      expect(secondLayer.has(key)).toBe(true);
    }

    const thirdLayer = excludedPreliminaryPairKeys(8, 4);
    for (const key of ["0:3", "1:2", "4:7", "5:6"]) {
      expect(thirdLayer.has(key)).toBe(true);
    }
  });

  it("7人4試合では全員から近い2試合ずつを削る", () => {
    expect(excludedPreliminaryPairKeys(7, 4)).toEqual(new Set([
      "0:1",
      "0:2",
      "1:3",
      "2:4",
      "3:5",
      "4:6",
      "5:6",
    ]));
  });

  it("6人と5人の2リーグでも共通n=4で全員4試合にする", () => {
    const tournament = tournamentWithPlayers(11, 4);
    const playerIds = tournament["participant-ids"];
    tournament["preliminary-league-count"] = 2;
    tournament["preliminary-groups"] = {
      A: playerIds.slice(0, 6),
      B: playerIds.slice(6),
    };
    const schedule = buildPreliminarySchedule(tournament);
    expect(schedule).toHaveLength(22);

    for (const playerId of playerIds) {
      const count = schedule.filter((match) => {
        return match["player-1-management-id"] === playerId
          || match["player-2-management-id"] === playerId;
      }).length;
      expect(count).toBe(4);
    }
  });

  it("8人6試合は連戦0を最優先し、その中で全員の消化試合数差を1以内に保つ", () => {
    const schedule = buildPreliminarySchedule(tournamentWithPlayers(8, 6));

    expect(consecutiveMatchCount(schedule)).toBe(0);
    expect(maximumProgressMatchCountSpread(schedule)).toBeLessThanOrEqual(1);
  });

  it("10人6試合の大きい表でも連戦0と消化試合数差1以内を両立する", () => {
    const schedule = buildPreliminarySchedule(tournamentWithPlayers(10, 6));

    expect(consecutiveMatchCount(schedule)).toBe(0);
    expect(maximumProgressMatchCountSpread(schedule)).toBeLessThanOrEqual(1);
  });

  it("9人4試合でも連戦0を維持しながら消化試合数差1以内で進める", () => {
    const schedule = buildPreliminarySchedule(tournamentWithPlayers(9, 4));

    expect(consecutiveMatchCount(schedule)).toBe(0);
    expect(maximumProgressMatchCountSpread(schedule)).toBeLessThanOrEqual(1);
  });

  it("4人完全総当たりは均等化より連戦回避を優先し、避けられない2回だけに抑える", () => {
    const schedule = buildPreliminarySchedule(tournamentWithPlayers(4, 3));
    expect(consecutiveMatchCount(schedule)).toBe(2);
  });
});

describe("result entry ordering", () => {
  it("対戦順に関係なく総当たり表の読み順へ並べる", () => {
    const tournament = tournamentWithPlayers(4, 3);
    const schedule = buildPreliminarySchedule(tournament);
    const orderedMatches = sortPreliminaryMatchesForEntry(
      tournament,
      schedule.map(asMatchRecord),
    );
    const pairKeys = orderedMatches.map((match) => pairKey(
      match["player-1-management-id"],
      match["player-2-management-id"],
    ));

    expect(pairKeys).toEqual([
      "0001:0002",
      "0001:0003",
      "0001:0004",
      "0002:0003",
      "0002:0004",
      "0003:0004",
    ]);
  });

  it("予選の後に生成された決勝カードは表順の後ろへ並べる", () => {
    const tournament = tournamentWithPlayers(4, 3);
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
    const tournament = tournamentWithPlayers(4, 3);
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

    expect(pairKey(
      nextMatch?.["player-1-management-id"] ?? "",
      nextMatch?.["player-2-management-id"] ?? "",
    )).toBe("0001:0003");
  });

  it("後ろに未入力がなければ先頭へ戻り、不明な保存IDは先頭から探す", () => {
    const tournament = tournamentWithPlayers(4, 3);
    const scheduled = buildPreliminarySchedule(tournament).map(asMatchRecord);
    const ordered = sortMatchesForResultEntry(tournament, scheduled);
    const firstId = ordered[0]["match-id"];
    const lastId = ordered.at(-1)!["match-id"];
    const mostlyCompleted = scheduled.map((match): MatchRecord =>
      match["match-id"] === firstId ? match : { ...match, status: "completed" });

    expect(nextPendingResultMatch(tournament, mostlyCompleted, lastId)?.["match-id"]).toBe(firstId);
    expect(nextPendingResultMatch(tournament, mostlyCompleted, "unknown")?.["match-id"]).toBe(firstId);
    const completed = mostlyCompleted.map((match): MatchRecord => ({ ...match, status: "completed" }));
    expect(nextPendingResultMatch(tournament, completed, lastId)).toBeNull();
  });
});

it("リーグ人数ごとに異なる試合数で予選カードを生成する", () => {
  const tournament = tournamentWithPlayers(11, 4);
  tournament["preliminary-groups"] = {
    A: tournament["participant-ids"].slice(0, 6),
    B: tournament["participant-ids"].slice(6),
  };
  tournament["preliminary-match-counts-by-league-size"] = {
    "size-6": 5,
    "size-5": 4,
  };

  const matches = buildPreliminarySchedule(tournament);
  const aMatches = matches.filter((match) => match["group-name"] === "A");
  const bMatches = matches.filter((match) => match["group-name"] === "B");

  expect(aMatches).toHaveLength(15);
  expect(bMatches).toHaveLength(10);
});


it("5人を3人・2人に分け、それぞれ2試合・1試合で生成できる", () => {
  const tournament = tournamentWithPlayers(5, 2);
  tournament["preliminary-league-count"] = 2;
  tournament["preliminary-groups"] = {
    A: tournament["participant-ids"].slice(0, 3),
    B: tournament["participant-ids"].slice(3),
  };
  tournament["preliminary-match-counts-by-league-size"] = {
    "size-3": 2,
    "size-2": 1,
  };

  const matches = buildPreliminarySchedule(tournament);
  expect(matches.filter((match) => match["group-name"] === "A")).toHaveLength(3);
  expect(matches.filter((match) => match["group-name"] === "B")).toHaveLength(1);
});

it("同じ大会設定からは同じ対戦順を生成し、入力設定を変更しない", () => {
  const tournament = tournamentWithPlayers(8, 6);
  const original = structuredClone(tournament);

  const first = buildPreliminarySchedule(tournament);
  const second = buildPreliminarySchedule(tournament);

  expect(first).toEqual(second);
  expect(tournament).toEqual(original);
});
