import { describe, expect, it } from "vitest";
import { participantKey, placementIdsForParticipants } from "../tournamentEditingModel";

describe("大会の参加者・順位編集", () => {
  it("参加者の並び順を比較から除外し、元の順序を変えない", () => {
    const ids = ["03", "01", "02"];
    expect(participantKey(ids)).toBe(participantKey(["02", "03", "01"]));
    expect(ids).toEqual(["03", "01", "02"]);
  });

  it("不参加者だけを既存順位から除き、残る選手の順位は変えない", () => {
    expect(placementIdsForParticipants(["04", "03", "02", "01"], ["01", "04", "02"]))
      .toEqual(["04", "02", "01"]);
  });
});
