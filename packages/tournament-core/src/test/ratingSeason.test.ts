import { describe, expect, it } from "vitest";
import type { MatchRecord, PlayerRecord, TournamentRecord } from "@shared/types";
import { calculateTournamentRatingPeriod, recalculateRatings } from "../rating";
import { replayRatings } from "../ratingReplay";

/** 2選手だけの同条件の対戦を、日付を変えながら検証します。 */
const players: PlayerRecord[] = ["0001", "0002"].map((id) => ({
  "management-id": id,
  "player-name": id,
  "is-anonymous": false,
  "login-id": "",
  "firebase-uid": "",
  "is-active": true,
  "is-rating-participant": true,
  "is-login-enabled": true,
  "created-at": "2026-01-01T00:00:00Z",
  "updated-at": "2026-01-01T00:00:00Z",
}));

function tournament(id: string, date: string): TournamentRecord {
  return {
    "tournament-id": id,
    "tournament-name": id,
    "held-on": date,
    "participant-ids": ["0001", "0002"],
    "preliminary-league-count": 1,
    "preliminary-match-count": 1,
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: ["0001", "0002"] },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": date + "T12:00:00Z",
    "placement-player-ids": ["0001", "0002"],
    "bey-entries": {},
    "finalized-at": date + "T14:00:00Z",
    "created-at": date + "T10:00:00Z",
    "updated-at": date + "T14:00:00Z",
    revision: 1,
  };
}

function match(id: string, date: string): MatchRecord {
  return {
    "match-id": "match-" + id,
    "player-1-management-id": "0001",
    "player-2-management-id": "0002",
    "player-1-score": 4,
    "player-2-score": 2,
    "round-name": "予選総当たり",
    "group-name": "A",
    "is-forfeit": false,
    "match-order": 1,
    status: "completed",
    "created-at": date + "T12:00:00Z",
    "updated-at": date + "T12:00:00Z",
  };
}

function bundle(id: string, date: string) {
  return { tournament: tournament(id, date), matches: [match(id, date)] };
}

describe("年度シーズンと30日基準のRD", () => {
  it("2027年4月にレートを初期化し、過去大会の結果は変えない", () => {
    const before = bundle("before", "2027-03-31");
    const after = bundle("after", "2027-04-01");
    const calculation = recalculateRatings(players, [after, before]);
    const initial = calculateTournamentRatingPeriod(players, after.tournament, after.matches, {});
    expect(calculation["tournament-results"].after.players["0001"].before.rating).toBe(1500);
    expect(calculation["tournament-results"].after.players["0001"].after.rating)
      .toBeCloseTo(initial["tournament-result"].players["0001"].after.rating, 7);
    expect(calculation["tournament-results"].before.players["0001"].after.rating)
      .toBeCloseTo(initial["tournament-result"].players["0001"].after.rating, 7);
  });

  it.each([
    [29, "2027-04-30"],
    [30, "2027-05-01"],
    [31, "2027-05-02"],
  ] as const)("休止%d日は通常計算・履歴再生のどちらでも30日単位でRDを補正する", (days, date) => {
    const first = bundle("first", "2027-04-01");
    const second = bundle("second", date);
    const calculated = recalculateRatings(players, [first, second]);
    const replayed = replayRatings(players, [first, second], { version: 1, checkpoints: [], resets: [] });
    const afterFirst = calculated["tournament-results"].first.players["0001"].after;
    const beforeSecond = calculated["tournament-results"].second.players["0001"].before;
    const expected = Math.sqrt(afterFirst.deviation ** 2 + (days / 30) * (173.7178 * afterFirst.volatility * 0.8) ** 2);
    expect(beforeSecond.deviation).toBeCloseTo(expected, 8);
    expect(beforeSecond.rating).toBeCloseTo(afterFirst.rating, 8);
    expect(replayed["tournament-results"].second.players["0001"].before).toMatchObject(beforeSecond);
  });
});

describe("レート計算の改修前回帰基準", () => {
  it("同日の大会を登録日時順に処理し、入力配列順に依存しない", () => {
    const first = bundle("z-first", "2027-04-02");
    const second = bundle("a-second", "2027-04-02");
    second.tournament["created-at"] = "2027-04-02T11:00:00Z";

    const result = recalculateRatings(players, [second, first]);
    const sorted = recalculateRatings(players, [first, second]);

    expect(result).toEqual(sorted);
    expect(result["tournament-results"]["a-second"].players["0001"].before)
      .toEqual(result["tournament-results"]["z-first"].players["0001"].after);
  });

  it("新シーズンでは不参加選手を次の大会で更新しない", () => {
    const thirdPlayer: PlayerRecord = {
      ...players[0],
      "management-id": "0003",
      "player-name": "0003",
    };
    const first = bundle("first", "2027-04-01");
    const second = bundle("second", "2027-05-01");
    const result = recalculateRatings([...players, thirdPlayer], [first, second]);

    // 欠席選手は大会別計算の対象外で、確定スナップショットの状態を保持する。
    expect(result.snapshots.first["0003"]).toBeDefined();
    expect(result.snapshots.second["0003"]).toEqual(result.snapshots.first["0003"]);
    expect(result["tournament-results"].second.players).not.toHaveProperty("0003");
  });
});
