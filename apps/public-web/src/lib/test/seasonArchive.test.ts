import { describe, expect, it } from "vitest";
import { parseSeasonArchive } from "../seasonArchive";

const tournament = {
  "held-on": "2026-11-10",
  "tournament-name": "テスト大会",
  "participant-ids": ["0001", "0002"],
  matches: [],
  ratings: [{ "player-id": "0001", rating: 1550, "rating-change": 50 }],
};

describe("parseSeasonArchive", () => {
  it("公開部分だけを大会IDごとに取得する", () => {
    const result = parseSeasonArchive({
      version: 2,
      "season-id": "legacy",
      tournaments: {
        "tournament-a": {
          "public-data": tournament,
          "private-data": { "key-id": "test-key", iv: "dummy", ciphertext: "dummy" },
        },
      },
    }, "legacy");
    expect(result.publicTournaments["tournament-a"].ratings[0].rating).toBe(1550);
    expect(result.privatePayloads["tournament-a"]["key-id"]).toBe("test-key");
    expect(Object.keys(result.publicTournaments["tournament-a"])).not.toContain("private-data");
  });

  it("シーズンID不一致を拒否する", () => {
    expect(() => parseSeasonArchive({
      version: 2, "season-id": "2027-04", tournaments: {},
    }, "legacy")).toThrow(/不正/);
  });

  it("公開データが壊れていれば全体を拒否する", () => {
    expect(() => parseSeasonArchive({
      version: 2, "season-id": "legacy",
      tournaments: { "tournament-a": { "public-data": { "held-on": "2026-11-10" } } },
    }, "legacy")).toThrow(/破損/);
  });
});
