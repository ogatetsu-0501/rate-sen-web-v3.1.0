import { describe, expect, it, vi } from "vitest";
import type { InitialPublishedWorkspaceResult } from "@workspace/types/workspaceType";
import { loadTerminalRestoreSnapshot } from "../loadTerminalRestoreSnapshot";

const published = {
  tournaments: [], notices: [], "rating-state": null, "cloudflare-preview-revision": 7,
};
function sources() {
  return {
    ensurePrivateDataKeyDocument: vi.fn(async () => ({ "active-key-id": "", keys: {}, "updated-at": "" })),
    loadConfirmedWorkspace: vi.fn(async (): Promise<InitialPublishedWorkspaceResult> => ({ state: "ready", data: published })),
    loadPublishedWorkspaceData: vi.fn(async () => ({ ...published, "cloudflare-preview-revision": undefined })),
    restorePreviewRatingHistory: vi.fn(async () => undefined),
    loadConfirmedPlayers: vi.fn(async () => []),
    loadPublishedPartsData: vi.fn(async () => ({ version: 1, "updated-at": "", categories: [], parts: [] })),
    assertConfirmedRevision: vi.fn(async () => {}),
  };
}

describe("端末復元の反映前に公開版を揃える", () => {
  it("現行版で参照するのは一致した公開基準だけ", async () => {
    const deps = sources();
    const result = await loadTerminalRestoreSnapshot(true, deps);
    expect(result.restoredData["cloudflare-preview-revision"]).toBe(7);
    expect(deps.loadConfirmedPlayers).toHaveBeenCalledWith(7);
    expect(deps.assertConfirmedRevision).toHaveBeenCalledWith(7);
    expect(deps.loadPublishedWorkspaceData).not.toHaveBeenCalled();
  });

  it("現行の公開版が空なら旧方式へ切り替えない", async () => {
    const deps = sources();
    deps.loadConfirmedWorkspace.mockResolvedValue({ state: "empty" });
    await expect(loadTerminalRestoreSnapshot(true, deps)).rejects.toThrow("確定公開版がありません");
    expect(deps.loadPublishedWorkspaceData).not.toHaveBeenCalled();
    expect(deps.loadConfirmedPlayers).not.toHaveBeenCalled();
  });

  it("読込の途中で公開版が変わった場合は復元データを返さない", async () => {
    const deps = sources();
    deps.assertConfirmedRevision.mockRejectedValue(new Error("公開版が変更されました"));
    await expect(loadTerminalRestoreSnapshot(true, deps)).rejects.toThrow("公開版が変更");
    expect(deps.loadPublishedPartsData).toHaveBeenCalledOnce();
  });
});
