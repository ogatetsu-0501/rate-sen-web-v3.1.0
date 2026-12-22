import { workspaceTournament } from "@workspace/test/fixtures/workspaceTournament";
import { describe, expect, it } from "vitest";
import type { TournamentRecord } from "@shared/types";
import {
  buildTournamentBracketTemplate,
  buildTournamentBracketTemplateForSpec,
} from "../tournamentBracket";

function tournament(overrides: Partial<TournamentRecord> = {}): TournamentRecord {
  return workspaceTournament({
    "tournament-id": "test",
    "tournament-name": "test",
    "held-on": "2026-09-13",
    "participant-ids": Array.from({ length: 16 }, (_, index) => `p${index + 1}`),
    "tournament-format": "league-and-tournament",
    "tournament-seed-player-ids": [],
    "preliminary-league-count": 3,
    "preliminary-match-count": 4,
    "preliminary-match-counts-by-league-size": {},
    ...overrides,
  });
}

describe("buildTournamentBracketTemplate", () => {
  it("1リーグ通常は上位4人を8人用紙の四隅へ配置する", () => {
    const template = buildTournamentBracketTemplate(tournament({
      "participant-ids": Array.from({ length: 8 }, (_, index) => `p${index + 1}`),
      "preliminary-league-count": 1,
    }));
    expect(template?.["layout-kind"]).toBe("eight-player-manual");
    expect(template?.rounds[0]?.matches.flatMap((match) => match.slots)).toEqual([
      "A1", "BYE", "A4", "BYE", "A3", "BYE", "A2", "BYE",
    ]);
  });

  it("2リーグ通常はA5+B3の8人トーナメントにする", () => {
    const template = buildTournamentBracketTemplate(tournament({
      "participant-ids": Array.from({ length: 10 }, (_, index) => `p${index + 1}`),
      "preliminary-league-count": 2,
    }));
    expect(template?.["layout-kind"]).toBe("eight-player-manual");
    expect(template?.rounds[0]?.matches.flatMap((match) => match.slots)).toEqual([
      "A1", "B3", "A4", "A5", "A3", "B1", "A2", "B2",
    ]);
  });

  it("3リーグ通常方式では予備戦枠にA/B/C順位ガイドを配置する", () => {
    const template = buildTournamentBracketTemplate(tournament());
    expect(template?.["layout-kind"]).toBe("three-league-standard");
    expect(template?.rounds[0]?.matches[0]?.slots).toEqual(["B3", "C3"]);
    expect(template?.rounds[0]?.matches[1]?.slots).toEqual(["A6", "B1"]);
    expect(template?.rounds[1]?.matches[0]?.slots).toEqual(["A1", "予備戦1勝者"]);
  });

  it("独自の進出枠は共通のシード配置を印刷し、3位決定戦を省略できる", () => {
    const template = buildTournamentBracketTemplate(tournament({
      "participant-ids": Array.from({ length: 8 }, (_, index) => `p${index + 1}`),
      "preliminary-league-count": 2,
      "finals-advance-mode": "balanced",
      "finals-advance-counts": { A: 2, B: 2 },
      "finals-third-place-match": false,
    }));
    expect(template?.rounds[0]?.matches.flatMap((match) => match.slots)).toEqual([
      "A1", "B2", "B1", "A2",
    ]);
    expect(template?.["third-place-slots"]).toBeNull();
    expect(template?.rounds.at(-1)?.["round-label"]).toBe("決勝");
  });

  it("保存済みのレート優先配置の2回戦免除も実際の空き枠どおりに印刷する", () => {
    const record = tournament({
      "tournament-format": "tournament-only",
      "participant-ids": ["1", "2", "3", "4", "5"],
      "tournament-seed-player-ids": ["1", "2", "3", "4", "5"],
      "tournament-seed-slots": ["1", null, null, null, "2", "5", "3", "4"],
    });
    expect(buildTournamentBracketTemplate(record)?.rounds[0].matches.flatMap(match => match.slots))
      .toEqual(["S1", "BYE", "BYE", "BYE", "S2", "S5", "S3", "S4"]);
  });

  it("トーナメントのみ8人では1位と2位シードを別の山へ置く", () => {
    const template = buildTournamentBracketTemplate(tournament({
      "tournament-format": "tournament-only",
      "participant-ids": Array.from({ length: 8 }, (_, index) => `p${index + 1}`),
      "preliminary-league-count": 1,
    }));
    const firstRoundSlots = template?.rounds[0]?.matches.flatMap((match) => match.slots);
    expect(firstRoundSlots).toEqual(["S1", "S8", "S4", "S5", "S2", "S7", "S3", "S6"]);
    expect(template?.["layout-kind"]).toBeUndefined();
  });
});

describe("buildTournamentBracketTemplateForSpec", () => {
  it("大会を作成せず3リーグ通常仕様を選べる", () => {
    const template = buildTournamentBracketTemplateForSpec("three-league-standard", 16);
    expect(template["layout-kind"]).toBe("three-league-standard");
    expect(template.rounds[0]?.matches[0]?.slots).toEqual(["B3", "C3"]);
    expect(template.rounds[1]?.matches[0]?.slots).toEqual(["A1", "予備戦1勝者"]);
  });

  it("1・2リーグ通常は共通の8人用紙レイアウトを使う", () => {
    const oneLeague = buildTournamentBracketTemplateForSpec("one-league-standard", 8);
    const twoLeague = buildTournamentBracketTemplateForSpec("two-league-standard", 8);
    expect(oneLeague["layout-kind"]).toBe("eight-player-manual");
    expect(twoLeague["layout-kind"]).toBe("eight-player-manual");
  });

  it.each([[0, 2], [2, 2], [8.9, 8], [32, 32], [33, 32]] as const)(
    "シード式の入力%sは%s人の帳票と一致する", (entered, expected) => {
      const actual = buildTournamentBracketTemplateForSpec("seeded", entered);
      expect(actual).toEqual(buildTournamentBracketTemplateForSpec("seeded", expected));
      const seedCount = actual.rounds[0].matches.flatMap(match => match.slots)
        .filter(label => /^S[0-9]+$/.test(label)).length;
      expect(seedCount).toBe(expected);
    },
  );

  it("32人用紙は指定人数と無関係に32枠・31試合を作る", () => {
    const template = buildTournamentBracketTemplateForSpec("thirty-two-player-manual", 4);
    expect(template["layout-kind"]).toBe("thirty-two-player");
    expect(template.rounds.map(round => round.matches.length)).toEqual([16, 8, 4, 2, 1]);
    expect(template.rounds[0].matches.flatMap(match => match.slots)).toEqual(Array.from({ length: 32 }, (_, index) => String(index + 1)));
    for (let roundIndex = 1; roundIndex < template.rounds.length; roundIndex += 1) {
      const previous = template.rounds[roundIndex - 1];
      expect(template.rounds[roundIndex].matches.flatMap(match => match.slots))
        .toEqual(previous.matches.map(match => `${match["match-label"]}勝者`));
    }
  });

  it("シード式は選択人数に合わせてS1から配置する", () => {
    const template = buildTournamentBracketTemplateForSpec("seeded", 8);
    const firstRoundSlots = template.rounds[0]?.matches.flatMap((match) => match.slots);
    expect(firstRoundSlots).toEqual(["S1", "S8", "S4", "S5", "S2", "S7", "S3", "S6"]);
    expect(template.rounds.map((round) => round["round-label"])).toEqual([
      "準々決勝",
      "準決勝",
      "決勝",
    ]);
  });
});
