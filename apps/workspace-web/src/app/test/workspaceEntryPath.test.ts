import { afterEach, describe, expect, it, vi } from "vitest";
import { isWorkspaceEntryPath } from "../workspaceEntryPath";

describe("管理画面の設定済み入口", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    window.history.replaceState(null, "", "/");
  });

  it("管理画面の入口が未設定なら起動しない", () => {
    vi.stubEnv("VITE_WORKSPACE_ENTRY_PATH", "");
    window.history.replaceState(null, "", "/anything");
    expect(isWorkspaceEntryPath()).toBe(false);
  });

  it("先頭と末尾のスラッシュを正規化して一致を判断する", () => {
    vi.stubEnv("VITE_WORKSPACE_ENTRY_PATH", "fixture-entry/");
    window.history.replaceState(null, "", "/fixture-entry");
    expect(isWorkspaceEntryPath()).toBe(true);
  });

  it("管理入口の配下やルートを別名として認めない", () => {
    vi.stubEnv("VITE_WORKSPACE_ENTRY_PATH", "/fixture-entry");
    window.history.replaceState(null, "", "/fixture-entry/child");
    expect(isWorkspaceEntryPath()).toBe(false);
    window.history.replaceState(null, "", "/");
    expect(isWorkspaceEntryPath()).toBe(false);
  });
});
