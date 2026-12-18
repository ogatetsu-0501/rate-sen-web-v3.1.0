import { describe, expect, it } from "vitest";
import type { FinalsAdvanceCounts, MatchRecord, TournamentRecord } from "@shared/types";
import {
  customFinalsSeedLabels,
  defaultFinalsAdvanceCounts,
  finalsAdvanceCounts,
  hasCustomFinalsAdvanceCounts,
} from "../finalsSettings";
import { derivePlacements, nextFinalsMatch } from "../bracket";
import { validateTournament } from "../validation";

function tournament(counts?: FinalsAdvanceCounts): TournamentRecord {
  const groupA = ["A1", "A2", "A3", "A4"];
  const groupB = ["B1", "B2", "B3", "B4"];
  return {
    "tournament-id": "finals-options-test",
    "tournament-name": "決勝設定テスト",
    "held-on": "2026-11-11",
    "participant-ids": [...groupA, ...groupB],
    "tournament-format": "league-and-tournament",
    "preliminary-league-count": 2,
    "preliminary-match-count": 3,
    "preliminary-match-counts-by-league-size": { "size-4": 3 },
    "finals-advance-mode": "balanced",
    "finals-advance-counts": counts,
    "finals-third-place-match": true,
    "collect-bey-data": false,
    "preliminary-groups": { A: groupA, B: groupB },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": { A: groupA, B: groupB },
    "preliminary-finalized-at": "2026-11-11T00:00:00Z",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": "2026-11-11T00:00:00Z",
    "updated-at": "2026-11-11T00:00:00Z",
    revision: 1,
  };
}

function completed(round: MatchRecord["round-name"], own: string, opponent: string): MatchRecord {
  return {
    "match-id": `${round}-${own}-${opponent}`,
    "player-1-management-id": own,
    "player-2-management-id": opponent,
    "player-1-score": 4,
    "player-2-score": 0,
    "round-name": round,
    "group-name": "",
    "match-order": 0,
    "is-forfeit": false,
    status: "completed",
    "created-at": "2026-11-11",
    "updated-at": "2026-11-11",
  };
}

describe("大会別の決勝進出人数", () => {
  it("従来方式の初期値を参加者数に合わせて扱い、固定配置は維持する", () => {
    expect(defaultFinalsAdvanceCounts(1, "standard", 8)).toEqual({ A: 4 });
    expect(defaultFinalsAdvanceCounts(2, "standard", 9)).toEqual({ A: 5, B: 3 });
    expect(defaultFinalsAdvanceCounts(2, "balanced", 9)).toEqual({ A: 4, B: 4 });
    expect(defaultFinalsAdvanceCounts(3, "standard", 12)).toEqual({ A: 4, B: 3, C: 3 });
    expect(defaultFinalsAdvanceCounts(3, "standard", 24)).toEqual({ A: 6, B: 3, C: 3 });
    expect(defaultFinalsAdvanceCounts(3, "balanced", 24)).toEqual({ A: 3, B: 3, C: 3 });
    expect(hasCustomFinalsAdvanceCounts(tournament())).toBe(false);
    expect(finalsAdvanceCounts(tournament())).toEqual({ A: 4, B: 4 });
    expect(nextFinalsMatch(tournament(), [])?.["player-1-management-id"]).toBe("A1");
    expect(nextFinalsMatch(tournament(), [])?.["player-2-management-id"]).toBe("B4");
  });

  it("リーグごとに独自の進出数を設定し、順位優先でシード配置する", () => {
    const custom = tournament({ A: 2, B: 2 });
    expect(hasCustomFinalsAdvanceCounts(custom)).toBe(true);
    expect(customFinalsSeedLabels(custom)).toEqual(["A1", "B1", "A2", "B2"]);
    validateTournament(custom);
    expect(nextFinalsMatch(custom, [])).toMatchObject({
      "round-name": "準決勝",
      "player-1-management-id": "A1",
      "player-2-management-id": "B2",
    });
  });

  it("明示した0名は設定に残し、省略したリーグと同様に決勝枠を作らない", () => {
    const explicitZero = tournament({ A: 0, B: 2 });
    const omitted = tournament({ B: 2 });

    expect(finalsAdvanceCounts(explicitZero)).toStrictEqual({ A: 0, B: 2 });
    expect(finalsAdvanceCounts(omitted)).toStrictEqual({ B: 2 });
    for (const configured of [explicitZero, omitted]) {
      expect(() => validateTournament(configured)).not.toThrow();
      expect(customFinalsSeedLabels(configured)).toEqual(["B1", "B2"]);
    }
  });

  it("3位決定戦なしなら準決勝後に決勝へ進み、1・2位まで確定する", () => {
    const custom = tournament({ A: 2, B: 2 });
    custom["finals-third-place-match"] = false;
    const matches = [
      completed("準決勝", "A1", "B2"),
      completed("準決勝", "B1", "A2"),
    ];
    expect(nextFinalsMatch(custom, matches)?.["round-name"]).toBe("決勝");
    matches.push(completed("決勝", "A1", "B1"));
    expect(derivePlacements(custom, matches)).toEqual(["A1", "B1"]);
  });

  it("実際のリーグ人数を超える設定と進出者2名未満を拒否する", () => {
    expect(() => validateTournament(tournament({ A: 5, B: 1 })))
      .toThrow("Aリーグの決勝進出数");
    expect(() => validateTournament(tournament({ A: 1, B: 0 })))
      .toThrow("合計は2〜32名");
  });
});
