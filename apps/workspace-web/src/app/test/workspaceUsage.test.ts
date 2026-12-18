import { describe, expect, it } from "vitest";
import { collectWorkspaceUsage } from "../workspaceUsage";

describe("大会履歴から削除できない選手・パーツを集める", () => {
  it("同じ選手・パーツの重複を除き、ベイ未登録の参加者も保護する", () => {
    const result = collectWorkspaceUsage([
      { tournament: { "participant-ids": ["p1", "p2"], "bey-entries": { p1: [{ parts: ["blade", "bit"] }] } } },
      { tournament: { "participant-ids": ["p1", "p3"], "bey-entries": { p3: [{ parts: ["bit", "ratchet"] }] } } },
    ]);
    expect([...result.protectedPlayerIds]).toEqual(["p1", "p2", "p3"]);
    expect([...result.usedPartIds]).toEqual(["blade", "bit", "ratchet"]);
  });

  it("大会がなければ空の索引を返す", () => {
    const result = collectWorkspaceUsage([]);
    expect(result.protectedPlayerIds.size).toBe(0);
    expect(result.usedPartIds.size).toBe(0);
  });
});
