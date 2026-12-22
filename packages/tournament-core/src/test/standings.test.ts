import { describe, expect, it } from "vitest";
import type { MatchRecord, TournamentRecord } from "@shared/types";
import { calculateGroupStandings, unresolvedJankenTieGroups, buildConfirmedPreliminaryRankings, validatePreliminaryResultsComplete } from "@core/standings";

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

function fixture(ids: string[], edges: Array<[string, string, number]>): [TournamentRecord, MatchRecord[]] {
  return [{ ...tournament, "participant-ids": ids, "preliminary-groups": { A: ids },
    "preliminary-match-count": ids.length - 1 }, edges.map(([winner, loser, score], index) => match(String(index + 1), winner, loser, 4, score))];
}

/** 5人が同率になるよう、対外2戦で得失点と得点を調整した合成総当たり。 */
function fiveWayTie(extra: Array<[string, string]>): [TournamentRecord, MatchRecord[]] {
  const ids = ["a", "b", "c", "d", "e"];
  const edges: Array<[string, string, number]> = [];
  for (const [i, id] of ids.entries()) {
    for (const offset of [1, 2]) {
      const opponent = ids[(i + offset) % ids.length];
      edges.push([id, opponent, extra.some(([winner, loser]) => winner === id && loser === opponent) ? 1 : 0]);
    }
  }
  for (const [i, id] of ids.entries()) {
    const against = 1 - extra.filter(([winner]) => winner === id).length;
    const forScore = 1 - extra.filter(([, loser]) => loser === id).length;
    const winner = i < 2 ? "f" : "g";
    const loser = i < 2 ? "g" : "f";
    edges.push([id, loser, against], [winner, id, forScore]);
  }
  edges.push(["g", "f", 0]);
  return fixture([...ids, "f", "g"], edges);
}

describe("同率者間の段階的な再判定", () => {
  it("4人同率が勝利数で2人ずつに分かれたら、それぞれ直接対決で再判定する", () => {
    const [record, matches] = fixture(["a", "b", "c", "d", "e"], [
      ["a", "b", 0], ["a", "c", 2], ["d", "a", 0], ["b", "c", 1], ["b", "d", 1],
      ["c", "d", 2], ["e", "a", 3], ["e", "b", 3], ["c", "e", 0], ["d", "e", 2],
    ]);
    const standings = calculateGroupStandings(record, matches, "A");
    expect(standings.slice(0, 4).map(s => [s.wins, s["point-difference"], s["points-for"]])).toEqual(Array.from({length: 4}, () => [2, 1, 11]));
    // c は元の4人間得失点差で d に負けるが、2人に分かれた後の直接対決では勝つ。
    expect(standings.map(s => s["management-id"])).toEqual(["a", "b", "c", "d", "e"]);
    expect(unresolvedJankenTieGroups(record, matches)).toEqual({});
    expect(buildConfirmedPreliminaryRankings(record, matches).A).toEqual(["a", "b", "c", "d", "e"]);
    expect(calculateGroupStandings(record, [...matches].reverse(), "A")).toEqual(standings);
  });

  it("同率者間の勝利数が同じなら得失点差で分割する", () => {
    const [record, matches] = fiveWayTie([["a", "b"]]);
    const standings = calculateGroupStandings(record, matches, "A");
    const tied = standings.filter(s => "abcde".includes(s["management-id"]));
    expect(tied.map(s => [s.wins, s["point-difference"], s["points-for"]])).toEqual(Array.from({length: 5}, () => [3, 0, 13]));
    expect(tied[0]["management-id"]).toBe("b");
    expect(tied.at(-1)?.["management-id"]).toBe("a");
  });

  it("同率者間の勝利数と得失点差も同じなら合計得点で分割し、残った2人は直接対決へ戻る", () => {
    const [record, matches] = fiveWayTie([["a", "b"], ["b", "d"], ["d", "a"]]);
    const standings = calculateGroupStandings(record, matches, "A");
    const tied = standings.filter(s => "abcde".includes(s["management-id"]));
    expect(tied.map(s => [s.wins, s["point-difference"], s["points-for"]])).toEqual(Array.from({length: 5}, () => [3, 0, 13]));
    expect(tied.slice(0, 3).map(s => s["management-id"])).toEqual(["a", "b", "d"]);
    expect(tied.slice(3).map(s => s["management-id"])).toEqual(["c", "e"]);
    expect(unresolvedJankenTieGroups(record, matches).A).toEqual([["a", "b", "d"]]);
  });

  it("リーグ内の別々の完全同率組は混ぜず、じゃんけん順が逆でも組をまたがない", () => {
    const [record, matches] = fixture(["a", "b", "c", "d", "e", "f"], [
      ["a", "b", 0], ["b", "c", 0], ["c", "a", 0], ["d", "e", 0], ["e", "f", 0], ["f", "d", 0],
      ...["a", "b", "c"].flatMap(a => ["d", "e", "f"].map(b => [a, b, 0] as [string,string,number])),
    ]);
    expect(unresolvedJankenTieGroups(record, matches).A).toEqual([["a", "b", "c"], ["d", "e", "f"]]);
    expect(buildConfirmedPreliminaryRankings({ ...record, "group-janken-orders": { A: ["f", "d", "e", "c", "b", "a"] } }, matches).A)
      .toEqual(["c", "b", "a", "f", "d", "e"]);
  });
});

describe("validatePreliminaryResultsComplete", () => {
  const valid = [
    match("1", "0002", "0001", 4, 0),
    match("2", "0002", "0003", 4, 3),
    match("3", "0001", "0003", 4, 2),
  ];
  const unexpected = [
    { ...match("4", "0001", "0002", 4, 0), "group-name": "B" as const },
    { ...match("5", "0002", "0003", 4, 3), "group-name": "B" as const },
  ];

  it("対戦者の入力順が違っても、揃った予選結果を受け付ける", () => {
    expect(() => validatePreliminaryResultsComplete(tournament, valid)).not.toThrow();
  });

  it("不足より先に予選外のカード数を報告する", () => {
    expect(() => validatePreliminaryResultsComplete(tournament, [valid[0], ...unexpected]))
      .toThrow("予選の組み合わせに含まれない結果が2件あります。");
  });

  it("予選外のカードより先に重複を報告する", () => {
    expect(() => validatePreliminaryResultsComplete(tournament, [
      valid[0], match("6", "0001", "0002", 4, 0), ...unexpected,
    ])).toThrow("同じ予選カードが複数登録されています。");
  });

  it("予選外と重複がなければ、未入力の試合数を報告する", () => {
    expect(() => validatePreliminaryResultsComplete(tournament, [valid[0]]))
      .toThrow("未入力の予選結果が2試合あります。");
  });
});
