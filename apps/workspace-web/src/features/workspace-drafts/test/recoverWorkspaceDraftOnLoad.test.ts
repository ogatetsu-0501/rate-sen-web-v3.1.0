import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CloudflarePreviewDeploymentStatus } from "@workspace/features/publish/types";
import { deleteMatchingWorkspaceDraft, loadActiveWorkspaceDraft, transitionPublicationLock } from "../firestoreDrafts";
import { recoverWorkspaceDraftOnLoad } from "../recoverWorkspaceDraftOnLoad";
import type { ActiveWorkspaceDraft } from "../types";

vi.mock("../firestoreDrafts", () => ({
  deleteMatchingWorkspaceDraft: vi.fn(),
  loadActiveWorkspaceDraft: vi.fn(),
  transitionPublicationLock: vi.fn(),
}));
vi.mock("@workspace/features/publish/masterPublication", () => ({ resolveMasterPublicationRevision: vi.fn() }));

const draft: ActiveWorkspaceDraft = {
  "draft-kind": "tournament-drafts", "target-id": "t1",
  document: { version: 1, "base-revision": 6, "draft-token": "old", "saved-at": "", payload: "{}" },
};
const state: CloudflarePreviewDeploymentStatus = {
  status: "published", revision: 8, "published-revision": 8, "updated-at": "", "error-code": "",
};

describe("再読込時の公開済み下書きの照合", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("公開の予約が残っていれば下書きのロックを解除しない", async () => {
    await expect(recoverWorkspaceDraftOnLoad({
      isStaticWorkspace: true, uid: "admin", onActiveDraft: vi.fn(),
      initialServerDraft: { ...draft, "is-publishing": true, "commit-started": false },
      loadPublicationStatus: async () => ({ ...state, "publication-reserved": true }),
    })).rejects.toThrow(new Error("別の公開処理が進行中です。時間をおいて再読み込みしてください。"));
    expect(transitionPublicationLock).not.toHaveBeenCalled();
    expect(deleteMatchingWorkspaceDraft).not.toHaveBeenCalled();
  });

  it("対象が同じでもトークンが異なる記録では下書きを保持する", async () => {
    const result = await recoverWorkspaceDraftOnLoad({
      isStaticWorkspace: true, uid: "admin", initialServerDraft: draft, onActiveDraft: vi.fn(),
      loadPublicationStatus: async () => ({ ...state, "draft-target-id": "t1", "draft-token": "different" }),
    });
    expect(result).toBe(draft);
    expect(deleteMatchingWorkspaceDraft).not.toHaveBeenCalled();
  });

  it("本人の配信記録に一致しても、別端末で更新された最新の下書きを保持する", async () => {
    const latest = { ...draft, document: { ...draft.document, "draft-token": "new" } };
    vi.mocked(deleteMatchingWorkspaceDraft).mockResolvedValue("changed");
    vi.mocked(loadActiveWorkspaceDraft).mockResolvedValue(latest);
    const onActiveDraft = vi.fn();
    const result = await recoverWorkspaceDraftOnLoad({
      isStaticWorkspace: true, uid: "admin", initialServerDraft: draft, onActiveDraft,
      loadPublicationStatus: async () => ({
        ...state, "published-draft-receipt": { revision: 7, "draft-target-id": "t1", "draft-token": "old" },
      }),
    });
    expect(deleteMatchingWorkspaceDraft).toHaveBeenCalledWith(expect.objectContaining({
      uid: "admin", id: "t1", expected: draft.document,
    }));
    expect(result).toBe(latest);
    expect(onActiveDraft).toHaveBeenLastCalledWith(latest);
  });
});
