import { workspaceEmptyParts } from "@workspace/test/fixtures/workspaceParts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { draftTargetKey, parseMasterDraft } from "@workspace/features/workspace-drafts/draftModel";
import { deleteMatchingWorkspaceDraft, loadActiveWorkspaceDraft, saveMasterDraft } from "@workspace/features/workspace-drafts/firestoreDrafts";
import type { ActiveWorkspaceDraft, MasterDraftDocument } from "@workspace/features/workspace-drafts/types";
import { publishWorkspaceMaster } from "../publishWorkspaceMaster";
import { PlayerDeletionRejected } from "../publicationTransportFailure";
import { buildMasterPublicationRequest } from "../masterPublication";
import { loadPublishedPartsData } from "@workspace/features/parts/partsStore";
import { loadStaticPublicationStatus, publishStaticMaster, reserveStaticDraft } from "../staticPublicationClient";

vi.mock("@workspace/features/parts/partsStore", () => ({ loadPublishedPartsData: vi.fn() }));
vi.mock("@workspace/features/workspace-drafts/draftModel", () => ({
  draftTargetKey: vi.fn(), parseMasterDraft: vi.fn(),
}));
vi.mock("@workspace/features/workspace-drafts/firestoreDrafts", () => ({
  deleteMatchingWorkspaceDraft: vi.fn(), loadActiveWorkspaceDraft: vi.fn(),
  saveMasterDraft: vi.fn(), transitionPublicationLock: vi.fn(),
}));
vi.mock("../masterPublication", () => ({
  buildMasterPublicationRequest: vi.fn(), resolveMasterPublicationRevision: vi.fn(),
}));
vi.mock("../staticPublicationClient", () => ({
  loadStaticPublicationStatus: vi.fn(), publishStaticMaster: vi.fn(), reconcileStaticPublication: vi.fn(),
  releaseStaticReservation: vi.fn(), reserveStaticDraft: vi.fn(),
}));

const document: MasterDraftDocument = {
  version: 1, "record-id": "n1", "base-revision": 4, "draft-token": "current", payload: "{}", "saved-at": "",
};
const active: ActiveWorkspaceDraft = {
  "draft-kind": "notice-drafts", "target-id": "n1", document,
};
function setup() {
  return {
    apiBaseUrl: "https://fixture.invalid", uid: "admin", expectedDraftToken: "current",
    getIdToken: vi.fn(async () => "fixture"), assertCanManageGlobal: vi.fn(),
    loadConfirmedWorkspace: vi.fn(async () => ({ state: "empty" as const })),
    refreshData: vi.fn(async () => {}), onActiveDraft: vi.fn(), onDraftToken: vi.fn(),
    onStatus: vi.fn(), onError: vi.fn(),
  };
}

describe("編集対象と公開基準を照合してからマスターを公開", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(loadActiveWorkspaceDraft).mockResolvedValue(active);
  });

  it("別端末で更新されたトークンの下書きを公開しない", async () => {
    const config = setup();
    await publishWorkspaceMaster({ ...config, expectedDraftToken: "old" });
    expect(config.onError).toHaveBeenCalledWith(expect.stringContaining("別端末で一時保存が更新"));
    expect(config.getIdToken).not.toHaveBeenCalled();
    expect(saveMasterDraft).not.toHaveBeenCalled();
    expect(deleteMatchingWorkspaceDraft).not.toHaveBeenCalled();
  });

  it("全体管理権限を確認してからお知らせの公開を開始する", async () => {
    const config = setup();
    config.assertCanManageGlobal.mockImplementation(() => { throw new Error("管理権限が必要"); });
    await publishWorkspaceMaster(config);
    expect(config.onError).toHaveBeenCalledWith("管理権限が必要");
    expect(config.getIdToken).not.toHaveBeenCalled();
    expect(reserveStaticDraft).not.toHaveBeenCalled();
  });

  it("公開基準が進んでいたら更新後に再確認を求め、自動公開しない", async () => {
    const config = setup();
    vi.mocked(parseMasterDraft).mockReturnValue({ document, value: { kind: "notice", notice: null } });
    vi.mocked(loadStaticPublicationStatus).mockResolvedValue({
      status: "published", revision: 5, "published-revision": 5, "updated-at": "", "error-code": "",
    });
    await publishWorkspaceMaster(config);
    expect(config.refreshData).toHaveBeenCalledOnce();
    expect(config.onStatus).toHaveBeenCalledWith(expect.stringContaining("もう一度公開"));
    expect(reserveStaticDraft).not.toHaveBeenCalled();
    expect(publishStaticMaster).not.toHaveBeenCalled();
  });
  it.each(["changed", "matching"] as const)("公開復旧で対象の一致を照合してから予約へ進む: %s", async comparison => {
    const config = setup();
    const fixed = { ...document, "base-target-key": "saved-target" };
    vi.mocked(loadActiveWorkspaceDraft).mockResolvedValue({
      ...active, document: fixed, "is-publishing": true, "commit-started": true, "proposal-id": "current",
    });
    const draft = { document: fixed, value: { kind: "notice", notice: null } } as const;
    vi.mocked(parseMasterDraft).mockReturnValue(draft);
    vi.mocked(loadStaticPublicationStatus).mockResolvedValue({
      status: "published", revision: 5, "published-revision": 5, "updated-at": "", "error-code": "",
    });
    const source = { tournaments: [], notices: [], "rating-state": null, "cloudflare-preview-revision": 5 };
    const loadConfirmedWorkspace = vi.fn(async () => ({ state: "ready" as const, data: source }));
    const parts = workspaceEmptyParts("fixture");
    vi.mocked(loadPublishedPartsData).mockResolvedValue(parts);
    vi.mocked(draftTargetKey).mockResolvedValue(comparison === "matching" ? "saved-target" : "changed-target");
    vi.mocked(reserveStaticDraft).mockRejectedValue(new Error("合成の予約停止"));

    await publishWorkspaceMaster({ ...config, loadConfirmedWorkspace });

    expect(draftTargetKey).toHaveBeenCalledExactlyOnceWith({
      kind: "notice-drafts", id: "n1", base: { revision: 5, data: source, parts },
    });
    if (comparison === "changed") {
      expect(config.onError).toHaveBeenCalledWith(expect.stringContaining("同じ編集対象が変更"));
      expect(buildMasterPublicationRequest).not.toHaveBeenCalled();
      expect(reserveStaticDraft).not.toHaveBeenCalled();
    } else {
      expect(buildMasterPublicationRequest).toHaveBeenCalledExactlyOnceWith(draft, undefined);
      expect(reserveStaticDraft).toHaveBeenCalledExactlyOnceWith(config.apiBaseUrl, "fixture", 5, "current");
      expect(config.onError).toHaveBeenCalledWith("合成の予約停止");
    }
    expect(saveMasterDraft).not.toHaveBeenCalled();
    expect(publishStaticMaster).not.toHaveBeenCalled();
    expect(deleteMatchingWorkspaceDraft).not.toHaveBeenCalled();
  });

  it.each([false, true])("削除拒否時に配信版を照合し、公開結果が不明なら下書きを維持する (%s)", async reserved => {
    const config = setup();
    const fixed = { ...document, "record-id": "p1" };
    vi.mocked(loadActiveWorkspaceDraft).mockResolvedValue({
      "draft-kind": "player-drafts", "target-id": "p1", document: fixed, "is-publishing": true, "commit-started": true, "proposal-id": "current",
    });
    vi.mocked(parseMasterDraft).mockReturnValue({ document: fixed, value: { kind: "player", "base-player-key": "base", player: null } });
    const published = { status: "published", revision: 4, "published-revision": 4, "updated-at": "", "error-code": "", "publication-reserved": false } as const;
    vi.mocked(loadStaticPublicationStatus).mockResolvedValueOnce(published).mockResolvedValueOnce({ ...published, "publication-reserved": reserved });
    vi.mocked(buildMasterPublicationRequest).mockReturnValue({ kind: "player-delete", "player-id": "p1", "expected-revision": 4, "draft-token": "current" });
    vi.mocked(publishStaticMaster).mockRejectedValue(new PlayerDeletionRejected("ログイン登録済みの選手は削除できません。"));
    vi.mocked(deleteMatchingWorkspaceDraft).mockResolvedValue("deleted");
    await publishWorkspaceMaster(config);
    expect(config.onError).toHaveBeenCalledWith("ログイン登録済みの選手は削除できません。");
    if (reserved) expect(deleteMatchingWorkspaceDraft).not.toHaveBeenCalled();
    else expect(deleteMatchingWorkspaceDraft).toHaveBeenCalledWith(expect.objectContaining({ id: "p1", allowPublishing: true, expected: fixed }));
    expect(config.refreshData).toHaveBeenCalledTimes(reserved ? 0 : 1);
  });

});
