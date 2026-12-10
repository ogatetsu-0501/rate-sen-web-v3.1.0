import { describe, expect, it, vi } from "vitest";
import type { PartsData } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { applyWorkspaceDraftOnLoad } from "../applyWorkspaceDraftOnLoad";
import type { ActiveWorkspaceDraft, MasterDraftDocument } from "../types";

const baseline: WorkspaceData = {
  players: [], tournaments: [], notices: [], "rating-state": null, "cloudflare-preview-revision": 8,
};
const baseParts: PartsData = { version: 1, "updated-at": "2026-12-07", categories: [], parts: [] };
const updatedParts: PartsData = { ...baseParts, "updated-at": "2026-12-08" };
function partsDraft(revision: number): ActiveWorkspaceDraft {
  const document: MasterDraftDocument = {
    version: 1, "record-id": "master", "base-revision": revision, "draft-token": "parts-token",
    "saved-at": "2026-12-08T00:00:00Z", payload: JSON.stringify({ kind: "parts", parts: updatedParts }),
  };
  return { "draft-kind": "parts-drafts", "target-id": "master", document };
}
function inputs(revision: number) {
  return {
    access: { uid: "admin", role: "super-admin" as const },
    serverDraft: partsDraft(revision), committed: [],
    loadedData: baseline, loadedParts: baseParts,
    replaceTournamentBundle: vi.fn(), recalculateWorkspaceInWorker: vi.fn(),
  };
}

describe("再読込で権限・公開版を照合してから一時保存を表示する", () => {
  it("パーツ下書きだけを復元し、元データを変えずに画面とトークンを返す", async () => {
    const options = inputs(8);
    const result = await applyWorkspaceDraftOnLoad(options);
    expect(result.data).toBe(baseline);
    expect(result.parts).toEqual(updatedParts);
    expect(baseParts["updated-at"]).toBe("2026-12-07");
    expect(result.navigation).toEqual({ page: "parts", key: "parts-drafts:master", token: "parts-token" });
    expect(options.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  });

  it("お知らせの下書きは元のパーツを維持し、お知らせ画面へ戻す", async () => {
    const options = inputs(8);
    const notice = {
      "notice-id": "fixture-notice", title: "合成のお知らせ", "published-on": "2026-12-01",
      url: "", "created-at": "", "updated-at": "",
    };
    const document: MasterDraftDocument = {
      version: 1, "record-id": "fixture-notice", "base-revision": 8, "draft-token": "notice-token",
      "saved-at": "2026-12-08T00:00:00Z", payload: JSON.stringify({ kind: "notice", notice }),
    };
    const result = await applyWorkspaceDraftOnLoad({
      ...options,
      serverDraft: { "draft-kind": "notice-drafts", "target-id": "fixture-notice", document },
    });
    expect(result.data.notices).toEqual([notice]);
    expect(result.parts).toBe(baseParts);
    expect(result.navigation).toEqual({ page: "notices", key: "notice-drafts:fixture-notice", token: "notice-token" });
    expect(options.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  });

  it("別の公開版では下書きを適用しない", async () => {
    const options = inputs(7);
    await expect(applyWorkspaceDraftOnLoad(options)).rejects.toThrow("一時保存の公開基準が変更");
    expect(options.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  });

  it("通常管理者にはパーツ下書きを適用しない", async () => {
    const options = inputs(8);
    await expect(applyWorkspaceDraftOnLoad({
      ...options, access: { uid: "admin", role: "admin" },
    })).rejects.toThrow("編集権限がありません");
  });
});
