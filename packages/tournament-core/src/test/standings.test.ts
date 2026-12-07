import { describe, expect, it } from "vitest";
import type { MatchRecord, TournamentRecord } from "@shared/types";
import { calculateGroupStandings } from "@core/standings";

const tournament: TournamentRecord = {
  "tournament-id": "t1",
  "tournament-name": "大会",
  "held-on": "2026-08-07",
  "participant-ids": ["0001", "0002", "0003"],
  "preliminary-league-count": 1,
  "preliminary-match-count": 2,
  "finals-advance-mode": "standard",
  "preliminary-groups": { A: ["0001", "0002", "0003"] },
  "group-janken-orders": {},
  "confirmed-preliminary-rankings": {},
  "preliminary-finalized-at": "",
  "placement-player-ids": [],
  "bey-entries": {},
  "finalized-at": "",
  "created-at": "x",
  "updated-at": "x",
  revision: 1,
};

function match(id: string, player1: string, player2: string, score1: number, score2: number): MatchRecord {
  return {
    "match-id": id,
    "player-1-management-id": player1,
    "player-2-management-id": player2,
    "player-1-score": score1,
    "player-2-score": score2,
    "round-name": "予選総当たり",
    "group-name": "A",
    "is-forfeit": false,
    "match-order": Number(id),
    status: "completed",
    "created-at": "x",
    "updated-at": "x",
  };
}

describe("calculateGroupStandings", () => {
  it("勝数の同率を得失点差で並べる", () => {
    const standings = calculateGroupStandings(tournament, [
      match("1", "0001", "0002", 4, 0),
      match("2", "0002", "0003", 4, 3),
      match("3", "0003", "0001", 4, 2),
    ], "A");
    expect(standings.map((item) => item["management-id"]))
      .toEqual(["0001", "0003", "0002"]);
  });
  it("勝数と得失点差が同じ場合は合計得点が多い方を上位にする", () => {
    const fourPlayerTournament: TournamentRecord = {
      ...tournament,
      "participant-ids": ["0001", "0002", "0003", "0004"],
      "preliminary-groups": { A: ["0001", "0002", "0003", "0004"] },
    };
    const standings = calculateGroupStandings(fourPlayerTournament, [
      match("1", "0001", "0003", 4, 3),
      match("2", "0002", "0004", 10, 9),
    ], "A");

    const player1 = standings.find((item) => item["management-id"] === "0001");
    const player2 = standings.find((item) => item["management-id"] === "0002");
    expect(player1?.wins).toBe(player2?.wins);
    expect(player1?.["point-difference"]).toBe(player2?.["point-difference"]);
    expect(player2?.["points-for"]).toBeGreaterThan(player1?.["points-for"] ?? 0);
    expect(player2?.rank).toBeLessThan(player1?.rank ?? Number.MAX_SAFE_INTEGER);
  });

});

describe("予選順位の改修前回帰基準", () => {
  it("3項目が同率なら未確定とし、登録したじゃんけん順で順位を確定する", () => {
    const matches = [
      match("1", "0001", "0002", 4, 2),
      match("2", "0002", "0003", 4, 2),
      match("3", "0003", "0001", 4, 2),
    ];
    const unresolved = calculateGroupStandings(tournament, matches, "A");
    expect(unresolved.map((item) => item["needs-janken"])).toEqual([true, true, true]);

    const confirmedTournament: TournamentRecord = {
      ...tournament,
      "group-janken-orders": { A: ["0003", "0001", "0002"] },
    };
    const confirmed = calculateGroupStandings(confirmedTournament, matches, "A");
    expect(confirmed.map((item) => item["management-id"])).toEqual(["0003", "0001", "0002"]);
    expect(confirmed.map((item) => item.rank)).toEqual([1, 2, 3]);
    expect(confirmed.map((item) => item["needs-janken"])).toEqual([false, false, false]);
  });
});
