import { describe, expect, it } from "vitest";
import type {
  FinalsAdvanceMode,
  MatchRecord,
  PreliminaryLeagueCount,
  TournamentRecord,
} from "@shared/types";
import { derivePlacements, nextFinalsMatch } from "@core/index";

function tournament(
  groups: Partial<Record<"A" | "B" | "C", string[]>>,
  leagueCount: PreliminaryLeagueCount,
  finalsMode: FinalsAdvanceMode = "standard",
): TournamentRecord {
  const participantIds = Object.values(groups).flat();
  return {
    "tournament-id": "t-final",
    "tournament-name": "決勝テスト",
    "held-on": "2026-08-19",
    "participant-ids": participantIds,
    "preliminary-league-count": leagueCount,
    "preliminary-match-count": 1,
    "finals-advance-mode": finalsMode,
    "preliminary-groups": groups,
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": groups,
    "preliminary-finalized-at": "2026-08-19T01:00:00Z",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": "2026-08-19T00:00:00Z",
    "updated-at": "2026-08-19T01:00:00Z",
    revision: 1,
  };
}

function pair(match: ReturnType<typeof nextFinalsMatch>): string {
  if (!match) {
    return "";
  }
  return `${match["player-1-management-id"]}:${match["player-2-management-id"]}`;
}

function completed(
  round: MatchRecord["round-name"],
  player1Id: string,
  player2Id: string,
): MatchRecord {
  return {
    "match-id": `${round}-${player1Id}-${player2Id}`,
    "player-1-management-id": player1Id,
    "player-2-management-id": player2Id,
    "player-1-score": 4,
    "player-2-score": 0,
    "round-name": round,
    "group-name": "",
    "is-forfeit": false,
    "match-order": 1,
    status: "completed",
    "created-at": "x",
    "updated-at": "x",
  };
}

describe("finals bracket", () => {
  it("1リーグ5〜8人は上位4人だけでA1vsA4・A3vsA2の準決勝へ進む", () => {
    const groupA = Array.from({ length: 8 }, (_, index) => `A${index + 1}`);
    expect(pair(nextFinalsMatch(tournament({ A: groupA }, 1), []))).toBe("A1:A4");
  });

  it("2リーグ通常はA5+B3をA1-B3 / A4-A5 / A3-B1 / A2-B2へ置く", () => {
    const groupA = Array.from({ length: 6 }, (_, index) => `A${index + 1}`);
    const groupB = Array.from({ length: 5 }, (_, index) => `B${index + 1}`);
    expect(pair(nextFinalsMatch(tournament({ A: groupA, B: groupB }, 2), []))).toBe("A1:B3");
  });

  it("2リーグ通常はAが5人でも同じ8枠を使う", () => {
    const groupA = Array.from({ length: 5 }, (_, index) => `A${index + 1}`);
    const groupB = ["B1", "B2", "B3", "B4"];
    expect(pair(nextFinalsMatch(tournament({ A: groupA, B: groupB }, 2), []))).toBe("A1:B3");
  });

  it("2リーグ均等は各4人でA1vsB4から開始する", () => {
    const groupA = ["A1", "A2", "A3", "A4"];
    const groupB = ["B1", "B2", "B3", "B4"];
    expect(pair(nextFinalsMatch(tournament({ A: groupA, B: groupB }, 2, "balanced"), [])))
      .toBe("A1:B4");
  });

  it("3リーグ通常はB3vsC3から開始し、A5/A6空欄をBYEとして扱う", () => {
    const target = tournament({
      A: ["A1", "A2", "A3", "A4"],
      B: ["B1", "B2", "B3", "B4"],
      C: ["C1", "C2", "C3", "C4"],
    }, 3);
    expect(pair(nextFinalsMatch(target, []))).toBe("B3:C3");

    const afterFirstZero = [completed("0回戦", "B3", "C3")];
    expect(pair(nextFinalsMatch(target, afterFirstZero))).toBe("C2:B2");
  });

  it("3リーグ均等はC3vsB3の勝者をA1へ当てる", () => {
    const target = tournament({
      A: ["A1", "A2", "A3"],
      B: ["B1", "B2", "B3"],
      C: ["C1", "C2", "C3"],
    }, 3, "balanced");
    expect(pair(nextFinalsMatch(target, []))).toBe("C3:B3");

    const afterZero = [completed("0回戦", "C3", "B3")];
    expect(pair(nextFinalsMatch(target, afterZero))).toBe("A1:C3");
  });
});

describe("tournament-only seeded bracket", () => {
  function seededTournament(seedIds: string[]): TournamentRecord {
    return {
      "tournament-id": "t-seeded",
      "tournament-name": "シード大会",
      "held-on": "2026-09-08",
      "participant-ids": [...seedIds],
      "tournament-format": "tournament-only",
      "tournament-seed-player-ids": [...seedIds],
      "preliminary-league-count": 1,
      "preliminary-match-count": 0,
      "finals-advance-mode": "standard",
      "preliminary-groups": {},
      "group-janken-orders": {},
      "confirmed-preliminary-rankings": {},
      "preliminary-finalized-at": "",
      "placement-player-ids": [],
      "bey-entries": {},
      "finalized-at": "",
      "created-at": "2026-09-08T00:00:00Z",
      "updated-at": "2026-09-08T00:00:00Z",
      revision: 1,
    };
  }

  it("8人では上位シード同士が後半まで当たらない", () => {
    const target = seededTournament(["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"]);
    const matches: MatchRecord[] = [];

    expect(pair(nextFinalsMatch(target, matches))).toBe("S1:S8");
    matches.push(completed("準々決勝", "S1", "S8"));
    expect(pair(nextFinalsMatch(target, matches))).toBe("S4:S5");
    matches.push(completed("準々決勝", "S4", "S5"));
    expect(pair(nextFinalsMatch(target, matches))).toBe("S2:S7");
    matches.push(completed("準々決勝", "S2", "S7"));
    expect(pair(nextFinalsMatch(target, matches))).toBe("S3:S6");
    matches.push(completed("準々決勝", "S3", "S6"));

    expect(pair(nextFinalsMatch(target, matches))).toBe("S1:S4");
    matches.push(completed("準決勝", "S1", "S4"));
    expect(pair(nextFinalsMatch(target, matches))).toBe("S2:S3");
    matches.push(completed("準決勝", "S2", "S3"));

    expect(pair(nextFinalsMatch(target, matches))).toBe("S4:S3");
    matches.push(completed("3位決定戦", "S4", "S3"));
    expect(pair(nextFinalsMatch(target, matches))).toBe("S1:S2");
  });

  it("3人大会はBYEを処理し、準決勝敗者を3位にする", () => {
    const target = seededTournament(["S1", "S2", "S3"]);
    const matches = [
      completed("準決勝", "S2", "S3"),
      completed("決勝", "S1", "S2"),
    ];
    expect(derivePlacements(target, matches)).toEqual(["S1", "S2", "S3"]);
  });
});

describe("league-only placements", () => {
  it("1リーグの確定順位をそのまま最終順位にする", () => {
    const target = tournament({ A: ["A1", "A2", "A3", "A4", "A5"] }, 1);
    target["tournament-format"] = "league-only";
    expect(derivePlacements(target, [])).toEqual(["A1", "A2", "A3", "A4"]);
    expect(nextFinalsMatch(target, [])).toBeNull();
  });
});
