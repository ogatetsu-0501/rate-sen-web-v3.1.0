import { describe, expect, it } from "vitest";
import {
  buildGuestLeagueTemplate,
  defaultGuestMatchCount,
  guestMatchCounts,
  guestParticipantLabel,
} from "../guestLeagueTemplate";

describe("guest round-robin tool", () => {
  it("初期値は6試合のまま、7試合以上も有効なら候補にする", () => {
    expect(guestMatchCounts(3)).toEqual([2]);
    expect(guestMatchCounts(7)).toEqual([2, 4, 6]);
    expect(guestMatchCounts(10)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(defaultGuestMatchCount(7)).toBe(6);
    expect(defaultGuestMatchCount(10)).toBe(6);
  });

  it("1枚分の仮参加者と対戦順を生成する", () => {
    const template = buildGuestLeagueTemplate(6, 4);
    expect(template).not.toBeNull();
    expect(template?.participantIds).toHaveLength(6);
    expect(template?.matches).toHaveLength(12);

    for (const participantId of template?.participantIds ?? []) {
      const matchCount = template?.matches.filter((match) => {
        return match["player-1-management-id"] === participantId
          || match["player-2-management-id"] === participantId;
      }).length;
      expect(matchCount).toBe(4);
    }
  });

  it("印刷上の参加者表記はA・B・C…を使う", () => {
    const template = buildGuestLeagueTemplate(4, 3);
    expect(template).not.toBeNull();
    const participantIds = template?.participantIds ?? [];
    expect(participantIds.map((id) => guestParticipantLabel(participantIds, id))).toEqual([
      "A",
      "B",
      "C",
      "D",
    ]);
  });

  it("7試合以上も生成でき、人数上限外や無効な試合数は生成しない", () => {
    expect(buildGuestLeagueTemplate(10, 9)).not.toBeNull();
    expect(buildGuestLeagueTemplate(13, 6)).toBeNull();
    expect(buildGuestLeagueTemplate(7, 5)).toBeNull();
  });
});
