import { describe, expect, it } from "vitest";
import type {
  FinalsAdvanceMode,
  MatchRecord,
  PreliminaryLeagueCount,
  TournamentRecord,
} from "@shared/types";
import { nextFinalsMatch } from "@core/index";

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
  it("1リーグは1位vs8位から開始する", () => {
    const groupA = Array.from({ length: 8 }, (_, index) => `A${index + 1}`);
    expect(pair(nextFinalsMatch(tournament({ A: groupA }, 1), []))).toBe("A1:A8");
  });

  it("2リーグ通常はA6+B2を使う", () => {
    const groupA = Array.from({ length: 6 }, (_, index) => `A${index + 1}`);
    const groupB = ["B1", "B2"];
    expect(pair(nextFinalsMatch(tournament({ A: groupA, B: groupB }, 2), []))).toBe("A1:B2");
  });

  it("Aが5人ならB3をA下位枠へ補填する", () => {
    const groupA = Array.from({ length: 5 }, (_, index) => `A${index + 1}`);
    const groupB = ["B1", "B2", "B3"];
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
