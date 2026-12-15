import { describe, expect, expectTypeOf, it } from "vitest";
import { decryptJson } from "@shared/crypto";
import type { calculateTournamentRatingPeriod } from "@core/rating";
import type {
  MatchRecord,
  MonthlyTournamentPrivateData,
  PartsData,
  PlayerRecord,
  PrivateDataKeyDocument,
  TournamentRecord,
} from "@shared/types";
import {
  buildMonthlyTournamentData,
  buildPublicPlayersData,
  buildPublicRatingStateData,
  buildStaticDataFiles,
  buildTournamentIndexData,
  createInitialPartsData,
  nextPartNameId,
  validateBeyDefinitions,
  validateCompletedMatch,
  validatePartRegistration,
  validatePlayer,
} from "@core/index";

const TEST_AES_KEY = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

function completedMatch(score1: number, score2: number): MatchRecord {
  return {
    "match-id": "m-001",
    "player-1-management-id": "0001",
    "player-2-management-id": "0002",
    "player-1-score": score1,
    "player-2-score": score2,
    "round-name": "予選総当たり",
    "group-name": "A",
    "is-forfeit": false,
    "match-order": 1,
    status: "completed",
    "created-at": "2026-08-17T00:00:00Z",
    "updated-at": "2026-08-17T00:00:00Z",
  };
}

function tournament(): TournamentRecord {
  return {
    "tournament-id": "t-0001",
    "tournament-name": "テスト大会",
    "held-on": "2026-08-17",
    "participant-ids": ["0001", "0002", "0003", "0004"],
    "preliminary-league-count": 1,
    "preliminary-match-count": 2,
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: ["0001", "0002", "0003", "0004"] },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "2026-08-17T01:00:00Z",
    "placement-player-ids": ["0001", "0002", "0003", "0004"],
    "bey-entries": {
      "0001": [{ parts: ["Lo-0001", "Ra-0001", "Bi-0001"] }],
    },
    "public-ratings": [
      { "player-id": "0001", rating: 1510, "rating-change": 10 },
    ],
    "finalized-at": "2026-08-17T02:00:00Z",
    "created-at": "2026-08-17T00:00:00Z",
    "updated-at": "2026-08-17T02:00:00Z",
    revision: 1,
  };
}

function player(overrides: Partial<PlayerRecord> = {}): PlayerRecord {
  return {
    "management-id": "0001",
    "player-name": "テスト",
    "is-anonymous": false,
    "login-id": "",
    "firebase-uid": "",
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": true,
    "created-at": "2026-08-17T00:00:00Z",
    "updated-at": "2026-08-17T00:00:00Z",
    ...overrides,
  };
}

describe("v3.5 score validation", () => {
  it("0〜10の異なる整数を受け付ける", () => {
    expect(() => validateCompletedMatch(completedMatch(0, 10))).not.toThrow();
    expect(() => validateCompletedMatch(completedMatch(10, 9))).not.toThrow();
  });

  it("同点と範囲外を拒否する", () => {
    expect(() => validateCompletedMatch(completedMatch(4, 4))).toThrow("同点");
    expect(() => validateCompletedMatch(completedMatch(11, 3))).toThrow("0〜10");
  });
});

describe("v3.5 parts master", () => {
  it("初期10種類と0001パーツを生成する", () => {
    const data = createInitialPartsData();
    expect(data.categories).toHaveLength(10);
    expect(data.parts).toHaveLength(10);
    expect(data.parts.at(0)?.["part-id"]).toBe("Lo-0001");
    expect(data.parts.at(-1)?.["part-id"]).toBe("Bi-0001");
  });

  it("削除済みIDを再利用せず種類ごとの発行番号を進める", () => {
    const data = createInitialPartsData();
    const categories = data.categories.map((category) => {
      return category["type-id"] === "Bi"
        ? { ...category, "next-part-number": 5 }
        : category;
    });
    const parts = [
      ...data.parts,
      { "part-id": "Bi-0003", "type-id": "Bi", "part-name-id": "0003", name: "テスト", enabled: true },
    ];
    expect(nextPartNameId(categories, parts, "Bi")).toBe("0005");
  });

  it("完全重複と種類ID衝突を拒否する", () => {
    const data = createInitialPartsData();
    expect(() => validatePartRegistration(
      data.categories,
      data.parts,
      "ビット",
      "Bi",
      "FB(フリーボール)",
    )).toThrow("すでに登録");
    expect(() => validatePartRegistration(
      data.categories,
      data.parts,
      "新種類",
      "Bi",
      "新パーツ",
    )).toThrow("使用済み");
  });

  it("プラロックチップだけは3ベイ間で同一パーツを重複できる", () => {
    const initial = createInitialPartsData();
    const parts = [
      ...initial.parts,
      { "part-id": "Lo-0002", "type-id": "Lo", "part-name-id": "0002", name: "ドラゴン", enabled: true },
    ];
    expect(() => validateBeyDefinitions([
      { parts: ["Lo-0002"] },
      { parts: ["Lo-0002"] },
      { parts: ["Bi-0001"] },
    ], parts, 3)).not.toThrow();
  });

  it("3ベイ間の同一パーツ重複と1ベイ内の種類重複を拒否する", () => {
    const initial = createInitialPartsData();
    const data: PartsData = {
      ...initial,
      parts: [
        ...initial.parts,
        { "part-id": "Bi-0002", "type-id": "Bi", "part-name-id": "0002", name: "別ビット", enabled: true },
      ],
    };
    expect(() => validateBeyDefinitions([
      { parts: ["Lo-0001"] },
      { parts: ["Lo-0001"] },
      { parts: ["Bi-0001"] },
    ], data.parts, 3)).toThrow("重複登録");
    expect(() => validateBeyDefinitions([
      { parts: ["Bi-0001", "Bi-0002"] },
      { parts: ["Lo-0001"] },
      { parts: ["Ra-0001"] },
    ], data.parts, 3)).toThrow("同じ種類");
  });
});

describe("v5.8.2 shared player login", () => {
  it("同じログインIDを複数ブレーダーに割り当てられ、不正文字は拒否する", () => {
    const existing = player({ "login-id": "family-user" });
    const linked = player({ "management-id": "0002", "login-id": "family-user" });
    // 入力単体の検証では同一ログインIDの共有を禁止しません。
    expect(() => validatePlayer(existing)).not.toThrow();
    expect(() => validatePlayer(linked)).not.toThrow();
    expect(() => validatePlayer(
      player({ "management-id": "0002", "login-id": "日本語ID" }),
    )).toThrow("半角英数字");
  });
});

describe("v3.5 monthly static data", () => {
  it("indexに月を持ち、月ファイルのスコア・採用ベイ・運営設定だけをまとめて暗号化する", async () => {
    const sourceTournament = tournament();
    sourceTournament["grants-next-placement-rating-protection"] = true;
    const bundle = { tournament: sourceTournament, matches: [completedMatch(7, 4)] };
    const index = buildTournamentIndexData([bundle]);
    expect(index.tournaments.at(0)?.month).toBe("2026-08");

    const keyDocument: PrivateDataKeyDocument = {
      "active-key-id": "private-v1",
      keys: { "private-v1": TEST_AES_KEY },
      "updated-at": "2026-08-17T00:00:00Z",
    };
    const monthly = await buildMonthlyTournamentData("2026-08", [bundle], keyDocument);
    expect(monthly["private-data"]["key-id"]).toBe("private-v1");
    expect(monthly.tournaments["t-0001"].matches.at(0)?.["player-1-id"]).toBe("0001");
    expect(monthly.tournaments["t-0001"]).not.toHaveProperty("bey-entries");
    expect(monthly.tournaments["t-0001"]).not.toHaveProperty("grants-next-placement-rating-protection");
    expect(monthly.tournaments["t-0001"].matches.at(0)).not.toHaveProperty("player-1-score");

    const decrypted = await decryptJson<MonthlyTournamentPrivateData>(
      monthly["private-data"],
      TEST_AES_KEY,
    );
    expect(decrypted.tournaments["t-0001"].results["m-001"]).toEqual([7, 4]);
    expect(decrypted.tournaments["t-0001"]["bey-entries"]["0001"].at(0)?.parts)
      .toEqual(["Lo-0001", "Ra-0001", "Bi-0001"]);
    expect(decrypted.tournaments["t-0001"]["grants-next-placement-rating-protection"])
      .toBe(true);
  });

  it("公開マスターの生成時刻は空欄を無視し、並び順と文字列としての最大を保持する", () => {
    const values = ["2026-09-01T00:00:00Z", "", "2026-10-01T00:00:00Z", "2026-08-28T02:00:00Z"];
    const players = values.map((stamp, index) => player({ "management-id": "000" + (index + 1), "updated-at": stamp }));
    const initial = structuredClone(players);
    const output = buildPublicPlayersData(players);
    expect(output["generated-at"]).toBe("2026-10-01T00:00:00Z");
    expect(output.players.map(player => player["player-id"])).toEqual(["0001", "0002", "0003", "0004"]);
    expect(players).toEqual(initial);
    expect(buildPublicPlayersData([])["generated-at"]).toBe("");
    expect(buildPublicPlayersData([player({ "updated-at": "" })])["generated-at"]).toBe("");
    const legacy = 20261210 as unknown as string;
    const legacyValues = [player({ "updated-at": "2026-10-01T00:00:00Z" }), player({ "updated-at": legacy })];
    expect(buildPublicPlayersData(legacyValues)["generated-at"]).toBe(legacy);
  });

  it("月別出力は完了した試合だけを元の順で保持し、一覧と月別の時刻は別に求める", async () => {
    const earlier = { ...tournament(), "tournament-id": "first", "held-on": "2026-08-16",
      "finalized-at": "2026-08-20T00:00:00Z", "updated-at": "" };
    const later = { ...tournament(), "tournament-id": "second", "held-on": "2026-08-19",
      "finalized-at": "2026-08-19T00:00:00Z", "updated-at": "2026-08-21T00:00:00Z" };
    const completed = completedMatch(7, 4);
    const unentered: MatchRecord = { ...completed, "match-id": "pending", status: "pending" as const,
      "player-1-score": null, "player-2-score": null };
    const laterMatch: MatchRecord = { ...completed, "match-id": "completed-final", "round-name": "決勝", "match-order": 2 };
    const bundles = [{ tournament: earlier, matches: [completed, unentered, laterMatch] }, { tournament: later, matches: [] }];
    const original = structuredClone(bundles);
    const key: PrivateDataKeyDocument = { "active-key-id": "synthetic", keys: { synthetic: TEST_AES_KEY }, "updated-at": "" };
    const index = buildTournamentIndexData(bundles);
    const month = await buildMonthlyTournamentData("2026-08", bundles, key);
    expect(index["generated-at"]).toBe(earlier["finalized-at"]);
    expect(index.tournaments.map(item => item["tournament-id"])).toEqual(["second", "first"]);
    expect(month["generated-at"]).toBe(later["updated-at"]);
    expect(month.tournaments.first.matches.map(match => [match["match-id"], match.phase]))
      .toEqual([["m-001", "qualifying"], ["completed-final", "final"]]);
    expect(month.tournaments.first.matches[0]).not.toHaveProperty("player-1-score");
    expect(bundles).toEqual(original);
  });

  it("公開選手の出力型を公開ID・公開名・有効状態の3項目に限定する", () => {
    type Row = ReturnType<typeof buildPublicPlayersData>["players"][number];
    expectTypeOf<Row>().toEqualTypeOf<{
      "player-id": string;
      "public-name": string;
      "is-active": boolean;
    }>();
  });

  it("players.jsonには公開名と有効状態だけを出しログイン情報を含めない", () => {
    const data = buildPublicPlayersData([
      player({ "login-id": "secret-login", "firebase-uid": "secret-uid" }),
    ]);
    expect(data.players.at(0)).toEqual({
      "player-id": "0001",
      "public-name": "テスト",
      "is-active": true,
    });
    expect(JSON.stringify(data)).not.toContain("secret-login");
    expect(JSON.stringify(data)).not.toContain("secret-uid");
  });

  it("匿名希望者はユーザー+3桁IDの公開名でplayers.jsonへ出力する", () => {
    const data = buildPublicPlayersData([
      player({ "management-id": "0001", "is-anonymous": true }),
    ]);
    expect(data.players.at(0)?.["public-name"]).toBe("ユーザー001");
  });

  it("公開大会のレート行を3項目に限定し、公開状態では旧形式の最終参加日省略を許す", () => {
    type TournamentRow = ReturnType<typeof calculateTournamentRatingPeriod>["public-ratings"][number];
    type StateRow = ReturnType<typeof buildPublicRatingStateData>["players"][string];
    expectTypeOf<TournamentRow>().toEqualTypeOf<{
      "player-id": string;
      rating: number;
      "rating-change": number;
    }>();
    expectTypeOf<StateRow>().toEqualTypeOf<{
      rating: number;
      deviation: number;
      volatility: number;
      "last-participated-on"?: string;
    }>();
  });

  it("レーティング公開対象外の選手はrating-state.json用データから除外する", () => {
    const ratingState = {
      version: 1,
      "last-tournament-id": "t-0001",
      "updated-at": "2026-08-17T02:00:00Z",
      players: {
        "0001": { rating: 1510, deviation: 300, volatility: 0.06 },
        "0002": { rating: 1490, deviation: 300, volatility: 0.06 },
      },
    };
    const data = buildPublicRatingStateData([
      player({ "management-id": "0001" }),
      player({ "management-id": "0002", "is-rating-participant": false }),
    ], ratingState);
    expect(Object.keys(data.players)).toEqual(["0001"]);
  });

  it("レーティング公開対象外の選手は月別大会JSONのratingsからも除外する", async () => {
    const sourceTournament = tournament();
    sourceTournament["public-ratings"] = [
      { "player-id": "0001", rating: 1510, "rating-change": 10 },
      { "player-id": "0002", rating: 1490, "rating-change": -10 },
    ];
    const ratingState = {
      version: 1,
      "last-tournament-id": "t-0001",
      "updated-at": "2026-08-17T02:00:00Z",
      players: {
        "0001": { rating: 1510, deviation: 300, volatility: 0.06 },
        "0002": { rating: 1490, deviation: 300, volatility: 0.06 },
      },
    };
    const keyDocument: PrivateDataKeyDocument = {
      "active-key-id": "private-v1",
      keys: { "private-v1": TEST_AES_KEY },
      "updated-at": "2026-08-17T00:00:00Z",
    };
    const files = await buildStaticDataFiles(
      [
        player({ "management-id": "0001" }),
        player({ "management-id": "0002", "is-rating-participant": false }),
      ],
      [{ tournament: sourceTournament, matches: [completedMatch(7, 4)] }],
      createInitialPartsData(),
      ratingState,
      keyDocument,
    );
    const monthly = JSON.parse(files["/data/tournaments/2026-08.json"] ?? "{}") as {
      tournaments: Record<string, { ratings: Array<{ "player-id": string }> }>;
    };
    expect(monthly.tournaments["t-0001"].ratings.map((rating) => rating["player-id"]))
      .toEqual(["0001"]);
  });
});
