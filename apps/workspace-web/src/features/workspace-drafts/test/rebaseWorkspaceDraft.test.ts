import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CloudflarePreviewDeploymentStatus } from "@workspace/features/publish/types";
import { assertDraftRebase, draftTargetKey, parseMasterDraft } from "../draftModel";
import { saveMasterDraft } from "../firestoreDrafts";
import { rebaseWorkspaceDraft } from "../rebaseWorkspaceDraft";

vi.mock("../draftModel", () => ({
  assertDraftRebase: vi.fn(),
  draftTargetKey: vi.fn(),
  parseMasterDraft: vi.fn(),
  playerDraftBaseKey: vi.fn(),
}));
vi.mock("../firestoreDrafts", () => ({ saveMasterDraft: vi.fn() }));
vi.mock("@workspace/features/tournament-drafts/draftModel", () => ({ parseTournamentDraft: vi.fn() }));
vi.mock("@workspace/features/tournament-drafts/firestoreDrafts", () => ({ saveTournamentDraft: vi.fn() }));

const inputs: Omit<Parameters<typeof rebaseWorkspaceDraft>[0], "loadPublicationStatus" | "assertCanManageGlobal"> = {
  access: { uid: "admin", role: "super-admin" },
  draft: {
    "draft-kind": "notice-drafts", "target-id": "notice",
    document: { version: 1, "base-revision": 6, "draft-token": "old", "saved-at": "", payload: "{}" },
  },
  nextBase: {
    revision: 7, data: { tournaments: [], notices: [] },
    parts: { version: 1, "updated-at": "", categories: [], parts: [] },
  },
  committed: [],
};

const confirmed: CloudflarePreviewDeploymentStatus = {
  status: "published", revision: 7, "published-revision": 7, "updated-at": "", "error-code": "",
};

describe("一時保存の基準版を更新する", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("別の公開処理が予約中なら、下書きの確認・保存を行わない", async () => {
    await expect(rebaseWorkspaceDraft({
      ...inputs, assertCanManageGlobal: vi.fn(),
      loadPublicationStatus: async () => ({ ...confirmed, "publication-reserved": true }),
    })).rejects.toThrow(new Error("別の公開処理が進行中です。時間をおいて再読み込みしてください。"));
    expect(draftTargetKey).not.toHaveBeenCalled();
    expect(saveMasterDraft).not.toHaveBeenCalled();
  });

  it.each([
    { ...confirmed, status: "publishing" as const },
    { ...confirmed, revision: 8 },
    { ...confirmed, "published-revision": 6 },
  ])("状態・候補・配信済みが一致しない場合は下書きを保存しない %#", async state => {
    await expect(rebaseWorkspaceDraft({
      ...inputs, assertCanManageGlobal: vi.fn(), loadPublicationStatus: async () => state,
    })).rejects.toThrow(new Error("別の公開処理が進行中です。時間をおいて再読み込みしてください。"));
    expect(draftTargetKey).not.toHaveBeenCalled();
    expect(saveMasterDraft).not.toHaveBeenCalled();
  });

  it("公開版と編集対象を確認し、元のトークンで保存競合を防ぐ", async () => {
    const document = { ...inputs.draft.document, "record-id": "notice" };
    const updated = { ...document, "base-revision": 7, "draft-token": "new" };
    const value = { kind: "notice" as const, notice: null };
    vi.mocked(draftTargetKey).mockResolvedValue("matching-key");
    vi.mocked(parseMasterDraft).mockReturnValue({ document, value });
    vi.mocked(saveMasterDraft).mockResolvedValue(updated);
    const permission = vi.fn();
    const result = await rebaseWorkspaceDraft({
      ...inputs, assertCanManageGlobal: permission, loadPublicationStatus: async () => confirmed,
    });
    expect(assertDraftRebase).toHaveBeenCalledWith(expect.objectContaining({ revision: 7, targetKey: "matching-key" }));
    expect(permission).toHaveBeenCalledOnce();
    expect(saveMasterDraft).toHaveBeenCalledWith(expect.objectContaining({
      baseRevision: 7, baseTargetKey: "matching-key", expectedToken: "old", value,
    }));
    expect(result.document).toEqual(updated);
  });
});
