import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CloudflarePreviewDeploymentStatus } from "@workspace/features/publish/types";
import { loadStaticPlayers, loadStaticRatingHistory } from "@workspace/features/publish/staticPublicationClient";
import { loadCommittedPlayers } from "@workspace/lib/firebase";
import { createWorkspacePublicationReads } from "../workspacePublicationReads";

const firebase = vi.hoisted(() => ({
  auth: { currentUser: null as null | { uid: string; getIdToken: () => Promise<string> } },
}));
vi.mock("@workspace/lib/firebase", () => ({
  ensurePrivateDataKeyDocument: vi.fn(), getWorkspaceFirebaseClients: () => firebase, loadCommittedPlayers: vi.fn(),
}));
vi.mock("@workspace/lib/publishedWorkspace", () => ({
  loadConfirmedStaticWorkspace: vi.fn(), loadInitialPublishedWorkspaceData: vi.fn(),
}));
vi.mock("@workspace/features/publish/staticPublicationClient", () => ({
  loadStaticPlayers: vi.fn(), loadStaticRatingHistory: vi.fn(),
}));

const published: CloudflarePreviewDeploymentStatus = {
  status: "published", revision: 7, "published-revision": 7, "updated-at": "", "error-code": "",
};
function sources(isStaticWorkspace = true) {
  return createWorkspacePublicationReads({
    access: { uid: "manager", role: "super-admin" }, apiBaseUrl: "https://fixture.invalid",
    isStaticWorkspace, loadPublicationStatus: async () => published,
  });
}

describe("管理画面が確定データを読む経路", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    firebase.auth.currentUser = null;
  });

  it("管理者と公開版が一致しない静的選手データを読まない", async () => {
    firebase.auth.currentUser = { uid: "different", getIdToken: vi.fn() };
    await expect(sources().loadConfirmedPlayers(7)).rejects.toThrow("確定選手の公開基準");
    expect(loadStaticPlayers).not.toHaveBeenCalled();
    expect(loadCommittedPlayers).not.toHaveBeenCalled();
  });

  it("ログインしていない状態ではレート履歴を要求しない", async () => {
    await expect(sources().restorePreviewRatingHistory({ "cloudflare-preview-revision": 7 })).rejects.toThrow("管理者ログイン");
    expect(loadStaticRatingHistory).not.toHaveBeenCalled();
  });

  it("旧モードだけで旧Firestoreの確定選手を参照する", async () => {
    vi.mocked(loadCommittedPlayers).mockResolvedValue([]);
    await expect(sources(false).loadConfirmedPlayers()).resolves.toEqual([]);
    expect(loadCommittedPlayers).toHaveBeenCalledOnce();
    expect(loadStaticPlayers).not.toHaveBeenCalled();
  });

  it("読込中に公開基準が変わった場合は適用を止める", async () => {
    await expect(sources().assertConfirmedRevision(7)).resolves.toBeUndefined();
    await expect(sources().assertConfirmedRevision(6)).rejects.toThrow("公開版が変更");
  });
});
