import { describe, expect, it } from "vitest";
import type {
  MonthlyTournamentEntry,
  MonthlyTournamentPrivateEntry,
  PublicTournamentIndexEntry,
} from "@shared/types";
import {
  summarizeLegacyMigration,
  verifyLegacyTournamentIntegrity,
} from "../legacyMigrationValidation";

/** 公開インデックスと同じ大会ID・日付・参加者・順位のテストデータです。 */
const indexEntry: PublicTournamentIndexEntry = {
  "tournament-id": "t-1",
  "tournament-name": "移行検証大会",
  "held-on": "2026-11-11",
  month: "2026-11",
  "participant-ids": ["p-1", "p-2"],
  "top-four": ["p-1", "p-2"],
};

/** 旧Hostingの月別公開データを最小構成で再現します。 */
const publicEntry: MonthlyTournamentEntry = {
  "tournament-name": indexEntry["tournament-name"],
  "held-on": indexEntry["held-on"],
  "participant-ids": ["p-1", "p-2"],
  "preliminary-league-count": 1,
  "preliminary-match-count": 1,
  "finals-advance-mode": "standard",
  "preliminary-groups": { A: ["p-1", "p-2"] },
  "group-janken-orders": {},
  "confirmed-preliminary-rankings": {},
  "preliminary-finalized-at": "2026-11-11T10:00:00Z",
  "placement-player-ids": ["p-1", "p-2"],
  "tournament-format": "league-only",
  matches: [
    {
      "match-id": "m-1",
      "player-1-id": "p-1",
      "player-2-id": "p-2",
      phase: "qualifying",
      group: "A",
      round: "予選総当たり",
      "match-order": 1,
      "is-forfeit": false,
    },
  ],
  ratings: [],
  "finalized-at": "2026-11-11T10:00:00Z",
  "created-at": "2026-11-11T08:00:00Z",
  "updated-at": "2026-11-11T10:00:00Z",
  revision: 1,
};

/** AES-GCM復号後の得点・ベイ情報の形を再現します。 */
const privateEntry: MonthlyTournamentPrivateEntry = {
  results: { "m-1": [4, 2] },
  "bey-entries": {
    "p-1": [{ parts: ["blade-1", "ratchet-1", "bit-1"] }],
    "p-2": [],
  },
};

describe("旧大会の移行前照合", () => {
  it("大会一覧・得点・採用ベイを照合して件数を集計する", () => {
    expect(verifyLegacyTournamentIntegrity(indexEntry, publicEntry, privateEntry))
      .toEqual({
        "participant-count": 2,
        "completed-match-count": 1,
        "bey-entry-count": 1,
        "score-total": 6,
      });
  });

  it("インデックスと月別大会の名前や参加者が食い違う場合は拒否する", () => {
    expect(() => verifyLegacyTournamentIntegrity(
      { ...indexEntry, "tournament-name": "別の名前" },
      publicEntry,
      privateEntry,
    )).toThrow("インデックス");
    expect(() => verifyLegacyTournamentIntegrity(
      indexEntry,
      { ...publicEntry, "participant-ids": ["p-1", "p-3"] },
      privateEntry,
    )).toThrow("インデックス");
  });

  it("試合結果の欠落、余分な試合、スコア範囲外を拒否する", () => {
    expect(() => verifyLegacyTournamentIntegrity(indexEntry, publicEntry, {
      ...privateEntry, results: {},
    })).toThrow("得点が欠落");

    expect(() => verifyLegacyTournamentIntegrity(indexEntry, publicEntry, {
      ...privateEntry, results: { ...privateEntry.results, "unknown-match": [1, 2] },
    })).toThrow("余分な試合ID");

    expect(() => verifyLegacyTournamentIntegrity(indexEntry, publicEntry, {
      ...privateEntry, results: { "m-1": [11, 0] },
    })).toThrow("得点が不正");
  });

  it("試合IDの重複と参加していない選手の対戦を拒否する", () => {
    expect(() => verifyLegacyTournamentIntegrity(indexEntry, {
      ...publicEntry,
      matches: [...publicEntry.matches, publicEntry.matches[0]],
    }, privateEntry)).toThrow("試合ID");

    expect(() => verifyLegacyTournamentIntegrity(indexEntry, {
      ...publicEntry,
      matches: [{ ...publicEntry.matches[0], "player-2-id": "unknown" }],
    }, privateEntry)).toThrow("対戦選手");
  });

  it("参加していない選手のベイ登録と不正なパーツ記録を拒否する", () => {
    expect(() => verifyLegacyTournamentIntegrity(indexEntry, publicEntry, {
      ...privateEntry,
      "bey-entries": { "unknown": [{ parts: ["blade"] }] },
    })).toThrow("採用ベイ登録先");

    expect(() => verifyLegacyTournamentIntegrity(indexEntry, publicEntry, {
      ...privateEntry,
      "bey-entries": { "p-1": [{ parts: [""] }] },
    })).toThrow("パーツ情報");
  });

  it("月別・全期間の照合値が同じ件数の合計になる", () => {
    const metrics = verifyLegacyTournamentIntegrity(indexEntry, publicEntry, privateEntry);
    const summary = summarizeLegacyMigration([
      { month: "2026-11", metrics },
      { month: "2026-10", metrics },
    ]);
    expect(summary.totals).toEqual({
      "tournament-count": 2,
      "participant-entry-count": 4,
      "completed-match-count": 2,
      "bey-entry-count": 2,
      "score-total": 12,
    });
    expect(summary.months.map((month) => month.month)).toEqual(["2026-10", "2026-11"]);
  });
});
