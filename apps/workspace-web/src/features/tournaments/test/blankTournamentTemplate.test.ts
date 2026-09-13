import { describe, expect, it } from "vitest";
import {
  buildBlankLeagueTemplates,
  createEmptyGroupAssignments,
} from "../blankTournamentTemplate";

/** 人数だけで作る空欄表が、本番のリーグ容量と対戦数に一致することを確認します。 */
describe("blankTournamentTemplate", () => {
  it("11人2リーグではA6人・B5人の空欄枠を作る", () => {
    const groups = createEmptyGroupAssignments(11, 2);
    expect(groups.A).toHaveLength(6);
    expect(groups.B).toHaveLength(5);
    expect(groups.C).toBeUndefined();
    expect(groups.A?.every((playerId) => playerId === "")).toBe(true);
  });

  it("11人2リーグ4試合の対戦順を人数だけで生成できる", () => {
    const templates = buildBlankLeagueTemplates(11, 2, 4, { "size-6": 4, "size-5": 4 }, "standard");
    expect(templates).toHaveLength(2);
    expect(templates[0]?.playerIds).toHaveLength(6);
    expect(templates[1]?.playerIds).toHaveLength(5);

    for (const template of templates) {
      const expectedMatchCount = template.playerIds.length * 4 / 2;
      const groupMatches = template.matches.filter((match) => {
        return match["group-name"] === template.groupName;
      });
      expect(groupMatches).toHaveLength(expectedMatchCount);
    }
  });
});
