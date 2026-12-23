import { describe, expect, it } from "vitest";
import { automaticTournamentPlan } from "../tournament-plan";

describe("automaticTournamentPlan", () => {
  it("2〜4人は1リーグ総当たりのみ", () => {
    for (const participantCount of [2, 3, 4]) {
      const plan = automaticTournamentPlan(participantCount);
      expect(plan["league-count"]).toBe(1);
      expect(plan["tournament-format"]).toBe("league-only");
      expect(plan["finals-layout"]).toBe("none");
      expect(plan["match-counts-by-league-size"][`size-${participantCount}`])
        .toBe(participantCount - 1);
    }
  });

  it("5〜8人は1リーグで上位4人用8人トーナメント", () => {
    for (const participantCount of [5, 6, 7, 8]) {
      const plan = automaticTournamentPlan(participantCount);
      expect(plan["league-count"]).toBe(1);
      expect(plan["tournament-format"]).toBe("league-and-tournament");
      expect(plan["finals-layout"]).toBe("eight-player-manual");
    }
    expect(automaticTournamentPlan(8)["match-counts-by-league-size"]["size-8"]).toBe(7);
  });

  it.each([
    { participants: 4.9, normalized: 4, format: "league-only", layout: "none" },
    { participants: 5, normalized: 5, format: "league-and-tournament", layout: "eight-player-manual" },
    { participants: 11.9, normalized: 11, format: "league-and-tournament", layout: "eight-player-manual" },
    { participants: 12, normalized: 12, format: "league-and-tournament", layout: "three-league-standard" },
  ])("$participants 人の入力から、人数と決勝方式を同じ基準で決める", ({ participants, normalized, format, layout }) => {
    expect(automaticTournamentPlan(participants)).toMatchObject({
      "participant-count": normalized,
      "tournament-format": format,
      "finals-layout": layout,
    });
  });

  it("複数リーグの8人枠は従来どおり6試合", () => {
    for (const count of [22, 23, 24]) {
      expect(automaticTournamentPlan(count)["match-counts-by-league-size"]["size-8"]).toBe(6);
    }
  });

  it("9〜11人は2リーグ、12〜24人は3リーグへ均等配分する", () => {
    expect(automaticTournamentPlan(9)["league-capacities"]).toEqual([5, 4]);
    expect(automaticTournamentPlan(10)["league-capacities"]).toEqual([5, 5]);
    expect(automaticTournamentPlan(11)["league-capacities"]).toEqual([6, 5]);

    expect(automaticTournamentPlan(12)["league-capacities"]).toEqual([4, 4, 4]);
    expect(automaticTournamentPlan(13)["league-capacities"]).toEqual([5, 4, 4]);
    expect(automaticTournamentPlan(14)["league-capacities"]).toEqual([5, 5, 4]);
    expect(automaticTournamentPlan(15)["league-capacities"]).toEqual([5, 5, 5]);
    expect(automaticTournamentPlan(16)["league-capacities"]).toEqual([6, 5, 5]);
    expect(automaticTournamentPlan(17)["league-capacities"]).toEqual([6, 6, 5]);
    expect(automaticTournamentPlan(18)["league-capacities"]).toEqual([6, 6, 6]);
    expect(automaticTournamentPlan(19)["league-capacities"]).toEqual([7, 6, 6]);
    expect(automaticTournamentPlan(20)["league-capacities"]).toEqual([7, 7, 6]);
    expect(automaticTournamentPlan(21)["league-capacities"]).toEqual([7, 7, 7]);
    expect(automaticTournamentPlan(22)["league-capacities"]).toEqual([8, 7, 7]);
    expect(automaticTournamentPlan(23)["league-capacities"]).toEqual([8, 8, 7]);
    expect(automaticTournamentPlan(24)["league-capacities"]).toEqual([8, 8, 8]);
  });
});
