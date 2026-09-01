import { describe, expect, it } from "vitest";
import {
  participantSlotLabel,
  preliminaryLeagueDisplayName,
} from "../preliminaryDisplay";

describe("preliminaryDisplay", () => {
  it("3リーグ時はエリート・レギュラー・オープンの順で表示する", () => {
    expect(preliminaryLeagueDisplayName(3, "A")).toBe("エリートリーグ");
    expect(preliminaryLeagueDisplayName(3, "B")).toBe("レギュラーリーグ");
    expect(preliminaryLeagueDisplayName(3, "C")).toBe("オープンリーグ");
  });

  it("2リーグ時はグレード・オープンの順で表示する", () => {
    expect(preliminaryLeagueDisplayName(2, "A")).toBe("グレードリーグ");
    expect(preliminaryLeagueDisplayName(2, "B")).toBe("オープンリーグ");
  });

  it("1リーグ時はレギュラーリーグと表示する", () => {
    expect(preliminaryLeagueDisplayName(1, "A")).toBe("レギュラーリーグ");
  });

  it("参加者枠はA/B/C…で表示し、26人を超える場合も連番文字にする", () => {
    expect(participantSlotLabel(0)).toBe("A");
    expect(participantSlotLabel(1)).toBe("B");
    expect(participantSlotLabel(25)).toBe("Z");
    expect(participantSlotLabel(26)).toBe("AA");
  });
});
