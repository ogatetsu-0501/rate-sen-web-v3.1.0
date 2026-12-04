import { describe, expect, it } from "vitest";
import { workspaceActivePage, workspaceNavigation } from "../navigation";

describe("管理画面のタブ", () => {
  it("Cloudflareのスーパー管理者は出力から始まる6タブ", () => {
    expect(workspaceNavigation(true, true).map(([page]) => page))
      .toEqual(["export", "players", "parts", "tournaments", "notices", "admin-users"]);
  });
  it("通常管理者に全体管理タブを表示しない", () => {
    expect(workspaceNavigation(true, false).map(([page]) => page))
      .toEqual(["export", "players", "tournaments"]);
  });
  it("Firebase版の旧タブと旧遷移を変えない", () => {
    expect(workspaceNavigation(false, true).map(([page]) => page))
      .toEqual(["players", "parts", "tournaments", "beys", "matches", "export", "notices", "statistics", "publish", "admin-users"]);
    expect(workspaceActivePage("matches", false)).toBe("matches");
  });
  it("Cloudflareでは旧大会関連ページを大会に統合する", () => {
    expect(workspaceActivePage("matches", true)).toBe("tournaments");
    expect(workspaceActivePage("beys", true)).toBe("tournaments");
    expect(workspaceActivePage("publish", true)).toBe("tournaments");
    expect(workspaceActivePage("statistics", true)).toBe("tournaments");
    expect(workspaceActivePage("export", true)).toBe("export");
  });
});
