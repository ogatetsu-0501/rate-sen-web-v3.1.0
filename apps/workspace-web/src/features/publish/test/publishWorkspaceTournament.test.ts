import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveTournamentDraft } from "@workspace/features/tournament-drafts/firestoreDrafts";
import { loadActiveWorkspaceDraft, transitionPublicationLock } from "@workspace/features/workspace-drafts/firestoreDrafts";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { publishWorkspaceTournament } from "../publishWorkspaceTournament";
import { commitStaticTournament, loadStaticPublicationStatus, releaseStaticReservation } from "../staticPublicationClient";
import type { CloudflarePreviewDeploymentStatus } from "../types";

vi.mock("@workspace/lib/firebase", () => ({ ensurePrivateDataKeyDocument: vi.fn() }));
vi.mock("@workspace/features/tournament-drafts/firestoreDrafts", () => ({ saveTournamentDraft: vi.fn() }));
vi.mock("@workspace/features/workspace-drafts/firestoreDrafts", () => ({
  deleteMatchingWorkspaceDraft: vi.fn(), loadActiveWorkspaceDraft: vi.fn(), transitionPublicationLock: vi.fn(),
}));
vi.mock("../scopedTournamentCalculation", () => ({ calculateScopedTournament: vi.fn() }));
vi.mock("../staticPublicationClient", () => ({
  commitStaticTournament: vi.fn(), loadStaticPublicationStatus: vi.fn(), loadStaticTournamentCalculation: vi.fn(),
  releaseStaticReservation: vi.fn(),
}));

const bundle: TournamentBundle = {
  tournament: {
    "tournament-id": "test", "tournament-name": "テスト大会", "held-on": "2026-12-08",
    "participant-ids": ["p1", "p2"], "preliminary-league-count": 1, "preliminary-match-count": 1,
    "preliminary-groups": { A: ["p1", "p2"] }, "group-janken-orders": {}, "confirmed-preliminary-rankings": {},
    "finals-advance-mode": "standard", "preliminary-finalized-at": "done", "placement-player-ids": ["p1", "p2"],
    "bey-entries": {}, "finalized-at": "done", "created-at": "", "updated-at": "", revision: 3,
  },
  matches: [],
};
const latest: CloudflarePreviewDeploymentStatus = {
  status: "published", revision: 8, "published-revision": 8, "updated-at": "", "error-code": "",
};
function options() {
  return {
    apiBaseUrl: "https://fixture.invalid", uid: "admin", bundle, revision: 7, draftToken: "previous",
    getIdToken: vi.fn(async () => "fixture"), assertCanEditTournament: vi.fn(),
    currentDraftTargetKey: vi.fn(async () => "test-base"),
    loadConfirmedWorkspace: vi.fn(async () => ({ state: "empty" as const })),
    refreshData: vi.fn(async () => {}), recover: vi.fn(async () => {}),
    onActiveDraft: vi.fn(), onDraftToken: vi.fn(), onError: vi.fn(), onStatus: vi.fn(), onProgress: vi.fn(),
  };
}

describe("大会公開の開始条件", () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it("未確定大会では公開状態や資格情報を取得しない", async () => {
    const config = options();
    await expect(publishWorkspaceTournament({
      ...config, bundle: { ...bundle, tournament: { ...bundle.tournament, "finalized-at": "" } },
    })).rejects.toThrow("大会結果を確定してください");
    expect(config.onError).toHaveBeenCalled();
    expect(config.getIdToken).not.toHaveBeenCalled();
    expect(saveTournamentDraft).not.toHaveBeenCalled();
  });

  it("確定開始済みの固定申請は新しく保存せず復旧へ渡す", async () => {
    vi.mocked(loadActiveWorkspaceDraft).mockResolvedValue({
      "draft-kind": "tournament-drafts", "target-id": "test", "is-publishing": true, "commit-started": true,
      document: { version: 1, "base-revision": 7, "draft-token": "previous", payload: "{}", "saved-at": "" },
    });
    const config = options();
    await publishWorkspaceTournament(config);
    expect(config.recover).toHaveBeenCalledWith(config.onProgress);
    expect(saveTournamentDraft).not.toHaveBeenCalled();
    expect(commitStaticTournament).not.toHaveBeenCalled();
  });

  it("新しい公開版があれば編集内容を旧基準の下書きとして保護し、公開はしない", async () => {
    vi.mocked(loadStaticPublicationStatus).mockResolvedValue(latest);
    vi.mocked(saveTournamentDraft).mockResolvedValue({
      version: 1, "tournament-id": "test", "base-revision": 7,
      "draft-token": "new", payload: "{}", "saved-at": "",
    });
    const config = options();
    await publishWorkspaceTournament(config);
    expect(saveTournamentDraft).toHaveBeenCalledWith(expect.objectContaining({
      bundle, baseRevision: 7, expectedToken: "previous", baseTargetKey: "test-base",
    }));
    expect(config.refreshData).toHaveBeenCalledOnce();
    expect(transitionPublicationLock).not.toHaveBeenCalled();
    expect(commitStaticTournament).not.toHaveBeenCalled();
    expect(releaseStaticReservation).not.toHaveBeenCalled();
  });
});
