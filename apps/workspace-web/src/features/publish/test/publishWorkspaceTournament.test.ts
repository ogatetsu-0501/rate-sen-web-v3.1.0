import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveTournamentDraft } from "@workspace/features/tournament-drafts/firestoreDrafts";
import { deleteMatchingWorkspaceDraft, loadActiveWorkspaceDraft, transitionPublicationLock } from "@workspace/features/workspace-drafts/firestoreDrafts";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { publishWorkspaceTournament } from "../publishWorkspaceTournament";
import { commitStaticTournament, loadStaticPublicationStatus, loadStaticTournamentCalculation, releaseStaticReservation } from "../staticPublicationClient";
import { calculateScopedTournament } from "../scopedTournamentCalculation";
import type { CloudflarePreviewDeploymentStatus, ScopedTournamentCalculationInput, ScopedTournamentCommitInput } from "../types";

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

  const fixedDraft = {
    version: 1 as const, "tournament-id": "test", "base-revision": 7,
    "draft-token": "fixed-proposal", payload: JSON.stringify(bundle),
    "saved-at": "2026-12-08T00:00:00Z",
  };
  function prepareAttempt() {
    vi.mocked(loadStaticPublicationStatus).mockResolvedValue({ ...latest, revision: 7, "published-revision": 7 });
    vi.mocked(saveTournamentDraft).mockResolvedValue(fixedDraft);
    vi.mocked(loadStaticTournamentCalculation).mockResolvedValue({} as ScopedTournamentCalculationInput);
    vi.mocked(calculateScopedTournament).mockResolvedValue({} as ScopedTournamentCommitInput);
    vi.mocked(transitionPublicationLock).mockResolvedValue(true);
    return {
      ...options(),
      loadConfirmedWorkspace: vi.fn(async () => ({
        state: "ready" as const,
        data: { tournaments: [bundle], notices: [], "rating-state": null, "cloudflare-preview-revision": 7 },
      })),
    };
  }

  it.each([
    new TypeError("合成の通信切断"),
    new DOMException("合成のタイムアウト", "TimeoutError"),
  ])("確定応答が返らない場合は二重送信せず、固定申請からの手動復旧に渡す: $name", async (failure) => {
    const config = prepareAttempt();
    vi.mocked(commitStaticTournament).mockRejectedValueOnce(failure);
    vi.mocked(releaseStaticReservation).mockRejectedValueOnce(new Error("合成の予約解除失敗"));

    await expect(publishWorkspaceTournament(config)).rejects.toBe(failure);

    const active = {
      "draft-kind": "tournament-drafts" as const, "target-id": "test", document: fixedDraft,
      "is-publishing": true, "commit-started": true, "proposal-id": "fixed-proposal",
    };
    expect(config.onActiveDraft).toHaveBeenLastCalledWith(active);
    expect(config.onError).toHaveBeenCalledWith(
      "公開結果を確認できません。一時保存を保持しました。「大会の公開を再試行」で公開状態を確認してください。",
    );
    expect(config.onStatus).not.toHaveBeenCalled();
    expect(config.refreshData).not.toHaveBeenCalled();
    expect(config.recover).not.toHaveBeenCalled();
    expect(commitStaticTournament).toHaveBeenCalledExactlyOnceWith(config.apiBaseUrl, "fixture", {
      proposal: expect.objectContaining({ "draft-token": "fixed-proposal", "expected-revision": 7 }),
      commit: {},
    });
    expect(vi.mocked(transitionPublicationLock).mock.calls.map(([, operation]) => operation)).toEqual(["commit"]);
    expect(vi.mocked(transitionPublicationLock).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(commitStaticTournament).mock.invocationCallOrder[0]);
    expect(deleteMatchingWorkspaceDraft).not.toHaveBeenCalled();
    expect(releaseStaticReservation).toHaveBeenCalledExactlyOnceWith(config.apiBaseUrl, "fixture", "fixed-proposal");

    vi.mocked(loadActiveWorkspaceDraft).mockResolvedValueOnce(active);
    await publishWorkspaceTournament(config);
    expect(config.recover).toHaveBeenCalledExactlyOnceWith(config.onProgress);
    expect(commitStaticTournament).toHaveBeenCalledTimes(1);
    expect(saveTournamentDraft).toHaveBeenCalledTimes(1);
  });

  it("準備中の通信失敗なら確定を送らず、一時保存を残したままロックを解除する", async () => {
    const config = prepareAttempt();
    const failure = new TypeError("合成の計算入力取得失敗");
    vi.mocked(loadStaticTournamentCalculation).mockRejectedValueOnce(failure);
    vi.mocked(loadActiveWorkspaceDraft).mockResolvedValueOnce(undefined).mockResolvedValueOnce({
      "draft-kind": "tournament-drafts", "target-id": "test", document: fixedDraft,
    });

    await expect(publishWorkspaceTournament(config)).rejects.toBe(failure);

    expect(vi.mocked(transitionPublicationLock).mock.calls.map(([, operation]) => operation)).toEqual(["release"]);
    expect(config.onActiveDraft).toHaveBeenLastCalledWith({
      "draft-kind": "tournament-drafts", "target-id": "test", document: fixedDraft,
    });
    expect(commitStaticTournament).not.toHaveBeenCalled();
    expect(deleteMatchingWorkspaceDraft).not.toHaveBeenCalled();
    expect(config.recover).not.toHaveBeenCalled();
    expect(config.onError).toHaveBeenCalledWith(failure.message);
  });
  it.each(["calculation", "commit"] as const)("Workerの固定エラーを実クライアントで受けても大会下書きを保持する: %s", async (phase) => {
    const config = prepareAttempt();
    const actual = await vi.importActual<typeof import("../staticPublicationClient")>("../staticPublicationClient");
    const fixedMessage = "大会の計算に必要な確定データを読み取れません。";
    const endpoint = "/api/preview/static/tournament-" + phase;
    const fail = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      expect(url.origin).toBe("https://fixture.invalid");
      expect(url.pathname).toBe(endpoint);
      return Response.json({ error: fixedMessage }, { status: 400 });
    });
    const draft = { "draft-kind": "tournament-drafts" as const, "target-id": "test", document: fixedDraft };
    if (phase === "calculation") {
      vi.mocked(loadStaticTournamentCalculation).mockImplementation(actual.loadStaticTournamentCalculation);
      vi.mocked(loadActiveWorkspaceDraft).mockResolvedValueOnce(undefined).mockResolvedValueOnce(draft);
    } else {
      vi.mocked(commitStaticTournament).mockImplementation(actual.commitStaticTournament);
    }
    vi.stubGlobal("fetch", fail);
    try {
      await expect(publishWorkspaceTournament(config)).rejects.toThrow(phase === "calculation"
        ? fixedMessage : "Static Assetsの公開操作に失敗しました (HTTP 400)。");
      expect(fail).toHaveBeenCalledTimes(1);
      expect(saveTournamentDraft).toHaveBeenCalledTimes(1);
      expect(deleteMatchingWorkspaceDraft).not.toHaveBeenCalled();
      expect(config.refreshData).not.toHaveBeenCalled();
      if (phase === "calculation") {
        expect(config.onActiveDraft).toHaveBeenLastCalledWith(draft);
        expect(config.onError).toHaveBeenCalledWith(fixedMessage);
        expect(commitStaticTournament).not.toHaveBeenCalled();
      } else {
        const retained = { ...draft, "is-publishing": true, "commit-started": true, "proposal-id": "fixed-proposal" };
        expect(config.onActiveDraft).toHaveBeenLastCalledWith(retained);
        expect(config.onError).toHaveBeenCalledWith(expect.stringContaining("一時保存を保持しました"));
        vi.mocked(loadActiveWorkspaceDraft).mockResolvedValueOnce(retained);
        await publishWorkspaceTournament(config);
        expect(config.recover).toHaveBeenCalledTimes(1);
        expect(fail).toHaveBeenCalledTimes(1);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("計算エラー本文が未知の文言なら詳細を表示しない", async () => {
    const config = prepareAttempt();
    const actual = await vi.importActual<typeof import("../staticPublicationClient")>("../staticPublicationClient");
    vi.mocked(loadStaticTournamentCalculation).mockImplementation(actual.loadStaticTournamentCalculation);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "合成の内部エラー" }, { status: 400 })));
    try {
      await expect(publishWorkspaceTournament(config)).rejects.toThrow("Static Assetsの公開操作に失敗しました (HTTP 400)。");
      expect(config.onError).not.toHaveBeenCalledWith(expect.stringContaining("合成の内部エラー"));
      expect(deleteMatchingWorkspaceDraft).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

});
