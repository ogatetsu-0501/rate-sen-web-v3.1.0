import { describe, expect, it } from "vitest";
import type { RatingState } from "@shared/types";
import {
  assignPreliminaryGroups,
  availablePreliminaryLeagueCounts,
  availablePreliminaryMatchCounts,
  defaultPreliminaryMatchCount,
  leagueCapacitiesFor,
} from "@core/index";

function ratingState(rating: number): RatingState {
  return {
    rating,
    deviation: 100,
    volatility: 0.06,
    "absence-count": 0,
  };
}

describe("league settings", () => {
  it("余りをA→B→Cへ1人ずつ配る", () => {
    expect(leagueCapacitiesFor(17, 3)).toEqual([6, 6, 5]);
    expect(leagueCapacitiesFor(16, 3)).toEqual([6, 5, 5]);
    expect(leagueCapacitiesFor(11, 2)).toEqual([6, 5]);
  });

  it("全リーグで全員同数にできるnだけを返す", () => {
    expect(availablePreliminaryMatchCounts(11, 2)).toEqual([2, 4]);
    expect(availablePreliminaryMatchCounts(15, 2)).toEqual([2, 4, 6]);
    expect(availablePreliminaryMatchCounts(17, 3)).toEqual([2, 4]);
    expect(defaultPreliminaryMatchCount(15, 2)).toBe(6);
    expect(defaultPreliminaryMatchCount(11, 2)).toBe(4);
  });

  it("全リーグで共通nを選べるリーグ数だけ選択可能にする", () => {
    expect(availablePreliminaryLeagueCounts(2)).toEqual([1]);
    expect(availablePreliminaryLeagueCounts(4)).toEqual([1, 2]);
    expect(availablePreliminaryLeagueCounts(5)).toEqual([1]);
    expect(availablePreliminaryLeagueCounts(6)).toEqual([1, 2, 3]);
    expect(availablePreliminaryLeagueCounts(7)).toEqual([1, 2]);
  });
});

describe("assignPreliminaryGroups", () => {
  it("境界の2人以外はレート順の所属を変えない", () => {
    const participantIds = Array.from({ length: 10 }, (_, index) => `p${index + 1}`);
    const states = Object.fromEntries(participantIds.map((playerId, index) => [
      playerId,
      ratingState(2000 - index * 10),
    ]));
    const groups = assignPreliminaryGroups(participantIds, states, "boundary-test", 2);
    const groupA = groups.A ?? [];
    const groupB = groups.B ?? [];

    expect(groupA).toHaveLength(5);
    expect(groupB).toHaveLength(5);
    expect(groupA.slice(0, 4)).toEqual(["p1", "p2", "p3", "p4"]);
    expect(groupB.slice(1)).toEqual(["p7", "p8", "p9", "p10"]);
    expect(new Set([groupA[4], groupB[0]])).toEqual(new Set(["p5", "p6"]));
  });

  it("同レートの並びをseed付きで先に確定し、再読込でも同じ組分けにする", () => {
    const participantIds = Array.from({ length: 12 }, (_, index) => `p${index + 1}`);
    const states = Object.fromEntries(participantIds.map((playerId) => [
      playerId,
      ratingState(1500),
    ]));
    const first = assignPreliminaryGroups(participantIds, states, "same-seed", 3);
    const second = assignPreliminaryGroups(participantIds, states, "same-seed", 3);

    expect(first).toEqual(second);
    expect(new Set(Object.values(first).flat())).toEqual(new Set(participantIds));
  });
});
