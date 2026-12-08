import { describe, expect, it } from "vitest";
import { workspaceScreens } from "../navigation";

describe("管理画面のタブと表示権限", () => {
  it("通常管理者は隠されたタブを直接選択しても管理画面を表示しない", () => {
    for (const page of ["parts", "notices", "statistics", "publish", "admin-users"] as const) {
      const screens = workspaceScreens(page, false, false, false);
      expect(Object.values(screens).every(visible => !visible)).toBe(true);
    }
    expect(workspaceScreens("parts", true, true, false).parts).toBe(true);
    expect(workspaceScreens("parts", true, false, false).parts).toBe(false);
  });

  it("Cloudflareでは大会修正のときだけ対戦とベイ登録を同じタブに表示する", () => {
    expect(workspaceScreens("matches", true, false, true))
      .toMatchObject({ tournaments: true, matches: true, beys: true });
    expect(workspaceScreens("tournaments", true, false, false))
      .toMatchObject({ tournaments: true, matches: false, beys: false });
    expect(workspaceScreens("statistics", true, true, false))
      .toMatchObject({ tournaments: true, statistics: false, publish: false });
  });

  it("旧版では結果・ベイ登録と管理統計・公開が別の画面として残る", () => {
    expect(workspaceScreens("matches", false, false, false))
      .toMatchObject({ tournaments: false, matches: true, beys: false });
    expect(workspaceScreens("beys", false, false, false).beys).toBe(true);
    expect(workspaceScreens("statistics", false, true, false).statistics).toBe(true);
    expect(workspaceScreens("publish", false, true, false).publish).toBe(true);
  });
});
