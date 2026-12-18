import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteMatchingWorkspaceDraft, loadActiveWorkspaceDraft } from "@workspace/features/workspace-drafts/firestoreDrafts";
import type { ActiveWorkspaceDraft } from "@workspace/features/workspace-drafts/types";
import { resolveMasterPublicationRevision } from "../masterPublication";
import { recoverTournamentPublication } from "../recoverTournamentPublication";
import { commitStaticTournament, loadStaticPublicationStatus, reconcileStaticPublication } from "../staticPublicationClient";
import type { CloudflarePreviewDeploymentStatus } from "../types";

vi.mock("@workspace/lib/firebase", () => ({ ensurePrivateDataKeyDocument: vi.fn() }));
vi.mock("@workspace/features/parts/partsStore", () => ({ loadPublishedPartsData: vi.fn() }));
vi.mock("@workspace/features/workspace-drafts/firestoreDrafts", () => ({
  deleteMatchingWorkspaceDraft: vi.fn(), loadActiveWorkspaceDraft: vi.fn(),
}));
vi.mock("../masterPublication", () => ({ resolveMasterPublicationRevision: vi.fn() }));
vi.mock("../scopedTournamentCalculation", () => ({ calculateScopedTournament: vi.fn() }));
vi.mock("../staticPublicationClient", () => ({
  commitStaticTournament: vi.fn(), loadStaticPublicationStatus: vi.fn(), loadStaticTournamentCalculation: vi.fn(),
  reconcileStaticPublication: vi.fn(), releaseStaticReservation: vi.fn(),
}));

const published: CloudflarePreviewDeploymentStatus = {
  status: "published", revision: 8, "published-revision": 8, "updated-at": "", "error-code": "",
};
const draft: ActiveWorkspaceDraft = {
  "draft-kind": "tournament-drafts", "target-id": "t1", "is-publishing": true, "commit-started": true,
  "proposal-id": "fixture", document: { version: 1, "base-revision": 7, "draft-token": "fixture", payload: "{}", "saved-at": "" },
};
function inputs() {
  return {
    apiBaseUrl: "https://fixture.invalid", uid: "admin", getIdToken: vi.fn(async () => "fixture"),
    loadConfirmedWorkspace: vi.fn(async () => ({ state: "empty" as const })),
    refreshData: vi.fn(async () => {}), onProgress: vi.fn(),
  };
}

describe("固定申請からの大会公開復旧", () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it("確定開始を記録していない下書きでは復旧を開始しない", async () => {
    vi.mocked(loadActiveWorkspaceDraft).mockResolvedValue({ ...draft, "commit-started": false });
    const options = inputs();
    await expect(recoverTournamentPublication(options)).rejects.toThrow("復旧対象の公開申請を確認できません");
    expect(options.getIdToken).not.toHaveBeenCalled();
    expect(commitStaticTournament).not.toHaveBeenCalled();
  });

  it("配信済みの記録を確認できた場合は再送せず、画面だけを更新する", async () => {
    vi.mocked(loadActiveWorkspaceDraft).mockResolvedValue(draft);
    vi.mocked(loadStaticPublicationStatus).mockResolvedValue({ ...published, status: "activation-uncertain" });
    vi.mocked(reconcileStaticPublication).mockResolvedValue(published);
    vi.mocked(resolveMasterPublicationRevision).mockReturnValue({ revision: 8, isPublished: true });
    const options = inputs();
    await recoverTournamentPublication(options);
    expect(reconcileStaticPublication).toHaveBeenCalledWith(options.apiBaseUrl, "fixture");
    expect(options.refreshData).toHaveBeenCalledOnce();
    expect(options.loadConfirmedWorkspace).not.toHaveBeenCalled();
    expect(commitStaticTournament).not.toHaveBeenCalled();
    expect(deleteMatchingWorkspaceDraft).not.toHaveBeenCalled();
  });

  it("基準の公開版を読み取れない場合は再送も下書き変更もしない", async () => {
    vi.mocked(loadActiveWorkspaceDraft).mockResolvedValue(draft);
    vi.mocked(loadStaticPublicationStatus).mockResolvedValue(published);
    const options = inputs();
    await expect(recoverTournamentPublication(options)).rejects.toThrow("公開基準が一致しません");
    expect(commitStaticTournament).not.toHaveBeenCalled();
    expect(deleteMatchingWorkspaceDraft).not.toHaveBeenCalled();
  });
});
