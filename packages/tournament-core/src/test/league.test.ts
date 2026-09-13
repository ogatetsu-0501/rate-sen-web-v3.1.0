import { describe, expect, it } from "vitest";
import type { RatingState, TournamentRecord } from "@shared/types";
import {
  assignPreliminaryGroups,
  availablePreliminaryLeagueCounts,
  availablePreliminaryMatchCounts,
  defaultPreliminaryMatchCount,
  defaultPreliminaryMatchCountForLeagueSize,
  leagueCapacitiesFor,
  preliminaryAssignmentRatingStates,
  seedTournamentPlayers,
} from "@core/index";

function ratingState(rating: number): RatingState {
  return {
    rating,
    deviation: 100,
    volatility: 0.06,
    "absence-count": 0,
  };
}

function tournament(
  id: string,
  heldOn: string,
  participantIds: string[],
  options: {
    grantsProtection?: boolean;
    playerId?: string;
    rating?: number;
    ratingChange?: number;
    finalized?: boolean;
  } = {},
): TournamentRecord {
  const createdAt = `${heldOn}T09:00:00+09:00`;
  const publicRatings = options.playerId
    ? [{
        "player-id": options.playerId,
        rating: options.rating ?? 1500,
        "rating-change": options.ratingChange ?? 0,
      }]
    : [];

  return {
    "tournament-id": id,
    "tournament-name": id,
    "held-on": heldOn,
    "participant-ids": participantIds,
    "preliminary-league-count": 1,
    "preliminary-match-count": Math.max(1, participantIds.length - 1),
    "grants-next-placement-rating-protection": !!options.grantsProtection,
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: participantIds },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": options.finalized === false ? "" : createdAt,
    "placement-player-ids": [],
    "bey-entries": {},
    "public-ratings": publicRatings,
    "finalized-at": options.finalized === false ? "" : createdAt,
    "created-at": createdAt,
    "updated-at": createdAt,
    revision: 1,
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

  it("リーグ人数別の初期値は実現可能な6試合以下の最大値にする", () => {
    expect(defaultPreliminaryMatchCountForLeagueSize(2)).toBe(1);
    expect(defaultPreliminaryMatchCountForLeagueSize(3)).toBe(2);
    expect(defaultPreliminaryMatchCountForLeagueSize(4)).toBe(3);
    expect(defaultPreliminaryMatchCountForLeagueSize(5)).toBe(4);
    expect(defaultPreliminaryMatchCountForLeagueSize(6)).toBe(5);
    expect(defaultPreliminaryMatchCountForLeagueSize(7)).toBe(6);
    expect(defaultPreliminaryMatchCountForLeagueSize(8)).toBe(6);
  });

  it("全リーグで共通nを選べるリーグ数だけ選択可能にする", () => {
    expect(availablePreliminaryLeagueCounts(2)).toEqual([1]);
    expect(availablePreliminaryLeagueCounts(4)).toEqual([1, 2]);
    expect(availablePreliminaryLeagueCounts(5)).toEqual([1, 2]);
    expect(availablePreliminaryLeagueCounts(6)).toEqual([1, 2, 3]);
    expect(availablePreliminaryLeagueCounts(7)).toEqual([1, 2, 3]);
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


describe("seedTournamentPlayers", () => {
  it("レート降順を維持し、同レートだけseed付きで並べる", () => {
    const participantIds = ["p1", "p2", "p3", "p4", "p5"];
    const states = {
      p1: ratingState(1800),
      p2: ratingState(1700),
      p3: ratingState(1700),
      p4: ratingState(1600),
      p5: ratingState(1500),
    };
    const first = seedTournamentPlayers(participantIds, states, "seed-a");
    const second = seedTournamentPlayers(participantIds, states, "seed-a");

    expect(first).toEqual(second);
    expect(first[0]).toBe("p1");
    expect(new Set(first.slice(1, 3))).toEqual(new Set(["p2", "p3"]));
    expect(first.slice(3)).toEqual(["p4", "p5"]);
  });
});

describe("preliminaryAssignmentRatingStates", () => {
  it("保護大会で下がった参加者は次回組み分けだけ開催前レートを使う", () => {
    const protectedTournament = tournament("t1", "2026-09-01", ["p1", "p2"], {
      grantsProtection: true,
      playerId: "p1",
      rating: 1550,
      ratingChange: -50,
    });
    const states = {
      p1: ratingState(1550),
      p2: ratingState(1580),
    };

    const result = preliminaryAssignmentRatingStates(
      ["p1", "p2"],
      states,
      [protectedTournament],
      {
        "tournament-id": "",
        "held-on": "2026-09-10",
        "created-at": "2026-09-02T10:00:00+09:00",
      },
    );

    expect(result.p1.rating).toBe(1600);
    expect(result.p2.rating).toBe(1580);
    expect(states.p1.rating).toBe(1550);
  });

  it("レートが下がっていない参加者には保護を付けない", () => {
    const protectedTournament = tournament("t1", "2026-09-01", ["p1", "p2"], {
      grantsProtection: true,
      playerId: "p1",
      rating: 1620,
      ratingChange: 20,
    });
    const states = { p1: ratingState(1620) };

    const result = preliminaryAssignmentRatingStates(
      ["p1"],
      states,
      [protectedTournament],
      {
        "tournament-id": "",
        "held-on": "2026-09-10",
        "created-at": "2026-09-02T10:00:00+09:00",
      },
    );

    expect(result.p1.rating).toBe(1620);
  });

  it("次の大会へ参加した後は保護を消費し、その次の大会には持ち越さない", () => {
    const protectedTournament = tournament("t1", "2026-09-01", ["p1", "p2"], {
      grantsProtection: true,
      playerId: "p1",
      rating: 1550,
      ratingChange: -50,
    });
    const consumedTournament = tournament("t2", "2026-09-05", ["p1", "p3"], {
      finalized: false,
    });
    const states = { p1: ratingState(1550) };

    const result = preliminaryAssignmentRatingStates(
      ["p1"],
      states,
      [protectedTournament, consumedTournament],
      {
        "tournament-id": "",
        "held-on": "2026-09-10",
        "created-at": "2026-09-06T10:00:00+09:00",
      },
    );

    expect(result.p1.rating).toBe(1550);
  });

  it("既存の次回大会を再抽選する場合はその大会自身で保護を消費した扱いにしない", () => {
    const protectedTournament = tournament("t1", "2026-09-01", ["p1", "p2"], {
      grantsProtection: true,
      playerId: "p1",
      rating: 1550,
      ratingChange: -50,
    });
    const targetTournament = tournament("t2", "2026-09-05", ["p1", "p3"], {
      finalized: false,
    });
    const states = { p1: ratingState(1550) };

    const result = preliminaryAssignmentRatingStates(
      ["p1"],
      states,
      [protectedTournament, targetTournament],
      targetTournament,
    );

    expect(result.p1.rating).toBe(1600);
  });
});
