import { expect, it, vi } from "vitest";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import { createWorkspaceTournamentDraftStorage } from "../createWorkspaceTournamentDraftStorage";
import type { StoredTournamentDraft } from "../types";

type Options = Parameters<typeof createWorkspaceTournamentDraftStorage>[0];
function bundle(id: string, name: string): TournamentBundle {
  return {
    tournament: {
      "tournament-id": id, "tournament-name": name, "held-on": "2026-12-01",
      "participant-ids": [], "preliminary-league-count": 1, "preliminary-match-count": 1,
      "finals-advance-mode": "standard", "preliminary-groups": {}, "group-janken-orders": {},
      "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "", "placement-player-ids": [],
      "bey-entries": {}, "finalized-at": "", "created-at": "", "updated-at": "", revision: 1,
    },
    matches: [],
  };
}
const draft: StoredTournamentDraft = {
  document: { version: 1, "tournament-id": "selected", "base-revision": 5, "draft-token": "stored", "saved-at": "fixture-time", payload: "fixture-payload" },
  bundle: bundle("selected", "テスト大会"),
};
const data: WorkspaceData = {
  players: [], notices: [], tournaments: [bundle("other", "別大会"), draft.bundle], "rating-state": null, "cloudflare-preview-revision": 5,
};
const summary = { id: "selected", token: "stored", name: "テスト大会", heldOn: "2026-12-01", savedAt: "fixture-time" };
function setup(overrides: Partial<Options> = {}) {
  const options = {
    uid: "fixture-user", data, selectedTournamentId: "selected", draftTokens: { selected: "prior" },
    captureCurrent: vi.fn<Options["captureCurrent"]>(() => () => true),
    assertCanEditTournament: vi.fn(), currentDraftTargetKey: vi.fn(async () => "target-key"),
    runBusy: vi.fn<Options["runBusy"]>(async action => { await action(); }),
    loadTournamentDrafts: vi.fn<Options["loadTournamentDrafts"]>(async () => [draft]),
    saveTournamentDraft: vi.fn<Options["saveTournamentDraft"]>(async () => draft.document),
    restoreSelectedTournamentDraft: vi.fn<Options["restoreSelectedTournamentDraft"]>(async () => data),
    replaceTournamentBundle: vi.fn<Options["replaceTournamentBundle"]>(),
    setData: vi.fn<Options["setData"]>(), setDraftTokens: vi.fn<Options["setDraftTokens"]>(),
    setActiveDraft: vi.fn<Options["setActiveDraft"]>(), setSelectedTournamentId: vi.fn(), setError: vi.fn(),
  };
  return { options, actions: createWorkspaceTournamentDraftStorage({ ...options, ...overrides }) };
}

it("未確定でも選択済みの大会だけを同じ公開基準とトークンで一時保存する", async () => {
  const { options, actions } = setup();
  await actions.handleSaveTournamentDraft();
  expect(options.assertCanEditTournament).toHaveBeenCalledExactlyOnceWith(draft.bundle.tournament);
  expect(options.currentDraftTargetKey).toHaveBeenCalledExactlyOnceWith("selected", 5);
  expect(options.saveTournamentDraft).toHaveBeenCalledExactlyOnceWith({
    uid: "fixture-user", bundle: draft.bundle, baseRevision: 5, baseTargetKey: "target-key", expectedToken: "prior",
  });
  expect(options.setActiveDraft).toHaveBeenCalledExactlyOnceWith({
    "draft-kind": "tournament-drafts", "target-id": "selected", document: draft.document,
  });
  expect(options.setData).not.toHaveBeenCalled();
});

it("大会が未選択または編集不可なら一時保存しない", async () => {
  const missing = setup({ selectedTournamentId: "" });
  await missing.actions.handleSaveTournamentDraft();
  expect(missing.options.setError).toHaveBeenCalledExactlyOnceWith("一時保存する大会を選択してください。");
  expect(missing.options.saveTournamentDraft).not.toHaveBeenCalled();
  const denied = setup();
  denied.options.assertCanEditTournament.mockImplementationOnce(() => { throw new Error("permission denied"); });
  await expect(denied.actions.handleSaveTournamentDraft()).rejects.toThrow("permission denied");
  expect(denied.options.currentDraftTargetKey).not.toHaveBeenCalled();
  expect(denied.options.saveTournamentDraft).not.toHaveBeenCalled();
});

it("本人の一覧から選んだ大会だけを復元し、別の大会のトークンを残す", async () => {
  const { options, actions } = setup();
  expect(await actions.handleLoadTournamentDrafts()).toEqual([summary]);
  expect(options.loadTournamentDrafts).toHaveBeenCalledExactlyOnceWith("fixture-user");
  expect(options.restoreSelectedTournamentDraft).not.toHaveBeenCalled();
  await actions.handleRestoreTournamentDraft(summary);
  expect(options.restoreSelectedTournamentDraft).toHaveBeenCalledExactlyOnceWith({
    uid: "fixture-user", summary, data, assertCanEditTournament: options.assertCanEditTournament,
    replaceTournamentBundle: options.replaceTournamentBundle,
  });
  expect(options.setData).toHaveBeenCalledExactlyOnceWith(data);
  const [apply] = options.setDraftTokens.mock.calls[0];
  expect(typeof apply === "function" && apply({ other: "kept" })).toEqual({ other: "kept", selected: "stored" });
  expect(options.setSelectedTournamentId).toHaveBeenCalledExactlyOnceWith("selected");
});

it("復元の照合が失敗したら一覧・選択・トークンを変更しない", async () => {
  const { options, actions } = setup();
  options.restoreSelectedTournamentDraft.mockRejectedValueOnce(new Error("revision changed"));
  await expect(actions.handleRestoreTournamentDraft(summary)).rejects.toThrow("revision changed");
  expect(options.setData).not.toHaveBeenCalled();
  expect(options.setDraftTokens).not.toHaveBeenCalled();
  expect(options.setSelectedTournamentId).not.toHaveBeenCalled();
});

it("再読込で古くなった大会の復元結果で画面・選択・トークンを上書きしない", async () => {
  let current = true;
  const { options, actions } = setup({ captureCurrent: () => () => current });
  options.restoreSelectedTournamentDraft.mockImplementationOnce(async () => {
    await Promise.resolve();
    current = false;
    return data;
  });
  await actions.handleRestoreTournamentDraft(summary);
  expect(options.setData).not.toHaveBeenCalled();
  expect(options.setDraftTokens).not.toHaveBeenCalled();
  expect(options.runBusy.mock.calls[0][2]?.()).toBe(false);
  expect(options.setSelectedTournamentId).not.toHaveBeenCalled();
});

it("公開基準の照合中に再読込したら古い大会の保存を開始しない", async () => {
  let current = true;
  const { options, actions } = setup({ captureCurrent: () => () => current });
  options.currentDraftTargetKey.mockImplementationOnce(async () => {
    await Promise.resolve();
    current = false;
    return "old-target";
  });
  await actions.handleSaveTournamentDraft();
  expect(options.saveTournamentDraft).not.toHaveBeenCalled();
  expect(options.setActiveDraft).not.toHaveBeenCalled();
  expect(options.setDraftTokens).not.toHaveBeenCalled();
  expect(options.runBusy.mock.calls[0][2]?.()).toBe(false);
});

it("開始済みの保存が再読込後に完了したら、その応答で表示中のトークンを変えない", async () => {
  let current = true;
  const { options, actions } = setup({ captureCurrent: () => () => current });
  options.saveTournamentDraft.mockImplementationOnce(async () => {
    await Promise.resolve();
    current = false;
    return draft.document;
  });
  await actions.handleSaveTournamentDraft();
  expect(options.saveTournamentDraft).toHaveBeenCalledOnce();
  expect(options.setActiveDraft).not.toHaveBeenCalled();
  expect(options.setDraftTokens).not.toHaveBeenCalled();
  expect(options.runBusy.mock.calls[0][2]?.()).toBe(false);
});
