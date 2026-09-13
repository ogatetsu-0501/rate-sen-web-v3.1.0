import { describe, expect, it } from "vitest";
import {
  availableStandaloneLeagueMatchCounts,
  buildStandaloneLeagueSheet,
  defaultStandaloneLeagueMatchCount,
} from "../standaloneLeague";

describe("standaloneLeague", () => {
  it("人数ごとに全員同数で成立する対戦数だけを返す", () => {
    expect(availableStandaloneLeagueMatchCounts(5)).toEqual([2, 4]);
    expect(availableStandaloneLeagueMatchCounts(6)).toEqual([1, 2, 3, 4, 5]);
    expect(availableStandaloneLeagueMatchCounts(8)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("既定値は成立する6試合以下の最大値にする", () => {
    expect(defaultStandaloneLeagueMatchCount(3)).toBe(2);
    expect(defaultStandaloneLeagueMatchCount(6)).toBe(5);
    expect(defaultStandaloneLeagueMatchCount(7)).toBe(6);
    expect(defaultStandaloneLeagueMatchCount(8)).toBe(6);
  });

  it("大会データなしで1リーグ分の対戦順を生成する", () => {
    const sheet = buildStandaloneLeagueSheet({
      "config-id": "test",
      "participant-count": 5,
      "match-count": 4,
    });

    expect(sheet.playerIds).toHaveLength(5);
    expect(sheet.matches).toHaveLength(10);
    expect(sheet.matches.every((match) => match["group-name"] === "A")).toBe(true);
  });
});
