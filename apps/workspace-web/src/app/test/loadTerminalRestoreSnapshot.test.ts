import { workspaceEmptyParts } from "@workspace/test/fixtures/workspaceParts";
import { describe, expect, it, vi } from "vitest";
import type { InitialPublishedWorkspaceResult } from "@workspace/lib/publishedWorkspace";
import { loadTerminalRestoreSnapshot } from "../loadTerminalRestoreSnapshot";
import { createConfirmedWorkspaceData } from "./fixtures/confirmedWorkspace";

function sources() {
  const published = createConfirmedWorkspaceData(7);
  return {
    ensurePrivateDataKeyDocument: vi.fn(async () => ({ "active-key-id": "", keys: {}, "updated-at": "" })),
    loadConfirmedWorkspace: vi.fn(async (): Promise<InitialPublishedWorkspaceResult> => ({ state: "ready", data: published })),
    loadPublishedWorkspaceData: vi.fn(async () => ({ ...published, "cloudflare-preview-revision": undefined })),
    restorePreviewRatingHistory: vi.fn(async () => undefined),
    loadConfirmedPlayers: vi.fn(async () => []),
    loadPublishedPartsData: vi.fn(async () => (workspaceEmptyParts())),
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
    expect(deps.ensurePrivateDataKeyDocument).not.toHaveBeenCalled();
  });

  it("現行の公開版が空なら旧方式へ切り替えない", async () => {
    const deps = sources();
    deps.loadConfirmedWorkspace.mockResolvedValue({ state: "empty" });
    await expect(loadTerminalRestoreSnapshot(true, deps)).rejects.toThrow("確定公開版がありません");
    expect(deps.loadPublishedWorkspaceData).not.toHaveBeenCalled();
    expect(deps.ensurePrivateDataKeyDocument).not.toHaveBeenCalled();
    expect(deps.loadConfirmedPlayers).not.toHaveBeenCalled();
  });

  it("読込の途中で公開版が変わった場合は復元データを返さない", async () => {
    const deps = sources();
    deps.assertConfirmedRevision.mockRejectedValue(new Error("公開版が変更されました"));
    await expect(loadTerminalRestoreSnapshot(true, deps)).rejects.toThrow("公開版が変更");
    expect(deps.loadPublishedPartsData).toHaveBeenCalledOnce();
  });
});

it("旧方式だけは先に復号鍵を用意し、そのまま復元に渡す", async () => {
  const deps = sources();
  const result = await loadTerminalRestoreSnapshot(false, deps);
  expect(deps.loadConfirmedWorkspace).not.toHaveBeenCalled();
  expect(deps.ensurePrivateDataKeyDocument).toHaveBeenCalledOnce();
  expect(deps.loadPublishedWorkspaceData).toHaveBeenCalledWith(await deps.ensurePrivateDataKeyDocument.mock.results[0].value);
  expect(result.restoredData["cloudflare-preview-revision"]).toBeUndefined();
});

it("現行版の取得に失敗したときは鍵の用意と後続処理に進まない", async () => {
  const deps = sources();
  deps.loadConfirmedWorkspace.mockRejectedValue(new Error("確定公開版が一致しません"));
  await expect(loadTerminalRestoreSnapshot(true, deps)).rejects.toThrow("確定公開版が一致しません");
  expect(deps.ensurePrivateDataKeyDocument).not.toHaveBeenCalled();
  expect(deps.loadPublishedWorkspaceData).not.toHaveBeenCalled();
  expect(deps.loadPublishedPartsData).not.toHaveBeenCalled();
});
