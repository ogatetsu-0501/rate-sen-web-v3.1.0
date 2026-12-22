import { expect, it, vi } from "vitest";
import { deleteMatchingWorkspaceDraft, loadActiveWorkspaceDraft, transitionPublicationLock } from "@workspace/features/workspace-drafts/firestoreDrafts";
import { recoverTournamentPublication } from "../recoverTournamentPublication";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { createWorkspacePublicationActions } from "../createWorkspacePublicationActions";

type Options = Parameters<typeof createWorkspacePublicationActions>[0];
const bundle: TournamentBundle = {
  tournament: {
    "tournament-id": "fixture", "tournament-name": "テスト大会", "held-on": "2026-12-01", "participant-ids": [],
    "preliminary-league-count": 1, "preliminary-match-count": 1, "finals-advance-mode": "standard",
    "preliminary-groups": {}, "group-janken-orders": {}, "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "",
    "placement-player-ids": [], "bey-entries": {}, "finalized-at": "", "created-at": "", "updated-at": "", revision: 1,
  }, matches: [],
};
function setup(overrides: Partial<Options> = {}) {
  const options = {
    uid: "fixture-user", apiBaseUrl: "https://preview.invalid",
    data: { tournaments: [bundle], players: [], notices: [], "rating-state": null, "cloudflare-preview-revision": 7 },
    activeDraft: { "draft-kind": "notice-drafts" as const, "target-id": "note", document: {
      version: 1 as const, "base-revision": 7, "draft-token": "current-token", "saved-at": "fixture", payload: "fixture",
    } },
    selectedTournamentId: "fixture", draftTokens: { fixture: "previous" },
    currentDraftTargetKey: vi.fn(async () => "target-key"), assertCanManageGlobal: vi.fn(), assertCanEditTournament: vi.fn(),
    loadConfirmedWorkspace: vi.fn<Options["loadConfirmedWorkspace"]>(), refreshData: vi.fn(async () => {}),
    handleSaveTournamentDraft: vi.fn(async () => {}),
    publishWorkspaceMaster: vi.fn<Options["publishWorkspaceMaster"]>(async () => {}),
    publishWorkspaceTournament: vi.fn<Options["publishWorkspaceTournament"]>(async () => {}),
    recoverTournamentPublication: vi.fn<Options["recoverTournamentPublication"]>(async () => {}),
    readWorkspacePublicationSession: vi.fn<Options["readWorkspacePublicationSession"]>(() => ({
      apiBaseUrl: "https://preview.invalid", getIdToken: vi.fn(async () => "synthetic"),
    })),
    setIsBusy: vi.fn(), setError: vi.fn(), setStatus: vi.fn(), setActiveDraft: vi.fn(), setDraftTokens: vi.fn(), setMasterDraftTokens: vi.fn(),
  };
  return { options, actions: createWorkspacePublicationActions({ ...options, ...overrides }) };
}

it("一時保存のみなら公開セッション・大会公開を呼ばない", async () => {
  const { options, actions } = setup();
  await actions.handleSaveCloudflarePreview(vi.fn());
  expect(options.handleSaveTournamentDraft).toHaveBeenCalledOnce();
  expect(options.readWorkspacePublicationSession).not.toHaveBeenCalled();
  expect(options.publishWorkspaceTournament).not.toHaveBeenCalled();
});

it("固定したマスターは同じ保存のトークンを優先し、未指定時だけ現在表示のトークンを使う", async () => {
  const { options, actions } = setup();
  await actions.handlePublishMasterDraft("new-token");
  await actions.handlePublishMasterDraft();
  expect(options.publishWorkspaceMaster.mock.calls.map(([x]) => [x.uid, x.expectedDraftToken])).toEqual([
    ["fixture-user", "new-token"], ["fixture-user", "current-token"],
  ]);
  const [payload] = options.publishWorkspaceMaster.mock.calls[0];
  payload.onDraftToken("notice-drafts:note", "confirmed");
  expect(options.setMasterDraftTokens).toHaveBeenCalledExactlyOnceWith({ "notice-drafts:note": "confirmed" });
  expect(options.setIsBusy.mock.calls).toEqual([[true], [false], [true], [false]]);
});

it("大会公開に選択大会・公開基準・期待トークンを渡し、同じ大会の基準を照合する", async () => {
  const { options, actions } = setup();
  const progress = vi.fn();
  await actions.handleSaveCloudflarePreview(progress, true);
  const [payload] = options.publishWorkspaceTournament.mock.calls[0];
  expect(payload).toMatchObject({ uid: "fixture-user", bundle, revision: 7, draftToken: "previous", onProgress: progress,
    assertCanEditTournament: options.assertCanEditTournament, recover: actions.handleRecoverTournamentPublication });
  expect(await payload.currentDraftTargetKey()).toBe("target-key");
  expect(options.currentDraftTargetKey).toHaveBeenCalledExactlyOnceWith("fixture", 7);
  payload.onDraftToken("confirmed");
  expect(options.setDraftTokens).toHaveBeenCalledExactlyOnceWith({ fixture: "confirmed" });
});

it("セッション不足・復旧失敗を同じ表示で知らせ、待機状態を解放する", async () => {
  const { options, actions } = setup();
  options.readWorkspacePublicationSession.mockReturnValueOnce(undefined);
  await actions.handlePublishMasterDraft();
  expect(options.publishWorkspaceMaster).not.toHaveBeenCalled();
  expect(options.setError).toHaveBeenCalledWith("管理者ログイン・検証用APIを確認してください。");
  expect(options.setIsBusy).not.toHaveBeenCalled();
  options.recoverTournamentPublication.mockRejectedValueOnce(new Error("test recovery failure"));
  await actions.handleRecoverTournamentPublication();
  expect(options.setError).toHaveBeenCalledWith("test recovery failure");
  expect(options.setIsBusy.mock.calls).toEqual([[true], [false]]);
  expect(options.publishWorkspaceTournament).not.toHaveBeenCalled();
});

vi.mock("@workspace/lib/firebase", () => ({ ensurePrivateDataKeyDocument: vi.fn() }));
vi.mock("@workspace/features/workspace-drafts/firestoreDrafts", () => ({
  deleteMatchingWorkspaceDraft: vi.fn(), loadActiveWorkspaceDraft: vi.fn(), transitionPublicationLock: vi.fn(),
}));

it("固定済み大会の照合POSTが通信失敗したとき、固定案内を出し下書きを変更しない", async () => {
  const { actions, options } = setup({ recoverTournamentPublication });
  const fixed = {
    "draft-kind": "tournament-drafts" as const, "target-id": "fixture",
    "is-publishing": true, "commit-started": true, "proposal-id": "fixture",
    document: { version: 1 as const, "base-revision": 7, "draft-token": "fixture", payload: "{}", "saved-at": "" },
  };
  const baseline = structuredClone(fixed);
  vi.mocked(loadActiveWorkspaceDraft).mockResolvedValue(fixed);
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({
      status: "activation-uncertain", revision: 8, "published-revision": 7, "updated-at": "", "error-code": "",
    }))
    .mockRejectedValueOnce(new TypeError("合成の通信切断"));
  vi.stubGlobal("fetch", fetcher);
  try {
    await actions.handleRecoverTournamentPublication();
    expect(options.setError).toHaveBeenLastCalledWith("大会の公開復旧に失敗しました。");
    expect(options.setIsBusy.mock.calls).toEqual([[true], [false]]);
    expect(fetcher.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
      ["https://preview.invalid/api/preview/static/status", "GET"],
      ["https://preview.invalid/api/preview/static/reconcile", "POST"],
    ]);
    expect(fixed).toEqual(baseline);
    expect(deleteMatchingWorkspaceDraft).not.toHaveBeenCalled();
    expect(transitionPublicationLock).not.toHaveBeenCalled();
    expect(options.refreshData).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
