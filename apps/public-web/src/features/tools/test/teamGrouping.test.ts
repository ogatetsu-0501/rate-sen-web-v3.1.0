import { describe, expect, it } from "vitest";
import {
  countRepeatedPairs,
  makeTeamGrouping,
  sameDayPairFrequencies,
} from "../teamGrouping";
import type { TeamParticipant, TeamRound } from "../types";

const players: TeamParticipant[] = Array.from({ length: 12 }, (_, i) => ({
  id: `P${i + 1}`,
  name: `選手${i + 1}`,
}));
const day = "2026-10-28";
function asRound(teams: string[][], date = day): TeamRound {
  return { id: `round-${date}`, date, createdAt: `${date}T09:00:00+09:00`, teams };
}
function seededRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}
function ids(result: ReturnType<typeof makeTeamGrouping>): string[][] {
  return result.groups.map((team) => team.map((person) => person.id));
}

describe("random team grouping with same-day pair avoidance", () => {
  it("毎回全員を1回ずつ、人数差1以内でランダムに分ける", () => {
    const first = makeTeamGrouping(players, 3, day, [], seededRandom(1));
    const second = makeTeamGrouping(players, 3, day, [], seededRandom(2));
    for (const result of [first, second]) {
      expect(result.groups.map((group) => group.length)).toEqual([4, 4, 4]);
      expect(result.groups.flat().map((person) => person.id).sort()).toEqual(players.map((person) => person.id).sort());
      expect(result.repeatedPairs).toBe(0);
    }
    expect(ids(first)).not.toEqual(ids(second));
  });

  it("前回と同じ組だったペアの再登場をなるべく抑える", () => {
    const initial = makeTeamGrouping(players, 3, day, [], seededRandom(7));
    const history = [asRound(ids(initial))];
    const next = makeTeamGrouping(players, 3, day, history, seededRandom(8));
    const freq = sameDayPairFrequencies(history, day);
    expect(countRepeatedPairs(ids(initial), freq)).toBe(18);
    expect(next.repeatedPairs).toBeLessThan(18);
    expect(next.repeatedPairs).toBeLessThanOrEqual(3);
  });

  it("以前のレート方式の履歴でも同じ日のペアを数える", () => {
    const old: TeamRound = { ...asRound([["P1", "P2"], ["P3", "P4"]]), mode: "ranked" };
    expect(sameDayPairFrequencies([old], day).size).toBe(2);
    expect(sameDayPairFrequencies([old], "2026-10-29").size).toBe(0);
  });

  it("日が変われば前日の重複はペナルティにしない", () => {
    const previous = asRound([["P1", "P2"], ["P3", "P4"]], "2026-10-27");
    expect(makeTeamGrouping(players.slice(0, 4), 2, day, [previous], seededRandom(3)).repeatedPairs).toBe(0);
  });

  it("人数差を抑え、重複参加者・不正チーム数は拒否する", () => {
    const result = makeTeamGrouping(players.slice(0, 11), 3, day, [], seededRandom(3));
    expect(result.groups.map((group) => group.length)).toEqual([4, 4, 3]);
    expect(() => makeTeamGrouping(players, 13, day, [])).toThrow();
    expect(() => makeTeamGrouping([players[0], players[0]], 2, day, [])).toThrow();
  });
});
