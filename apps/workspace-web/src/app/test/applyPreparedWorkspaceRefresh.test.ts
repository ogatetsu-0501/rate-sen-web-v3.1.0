import { workspaceEmptyParts } from "@workspace/test/fixtures/workspaceParts";
import { expect, it, vi } from "vitest";
import { workspaceTournament } from "@workspace/test/fixtures/workspaceTournament";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { applyPreparedWorkspaceRefresh } from "../applyPreparedWorkspaceRefresh";

type Prepared = Parameters<typeof applyPreparedWorkspaceRefresh>[0];
const loadedParts: Prepared["loadedParts"] = workspaceEmptyParts("fixture");
const drafts = ["fixture-first", "fixture-selected"].map(id => ({
  tournament: workspaceTournament({
    "tournament-id": id, "tournament-name": "合成", "held-on": "2026-12-01", "participant-ids": [],
  }),
  matches: [],
}));
const loadedData: WorkspaceData = {
  players: [], tournaments: drafts, notices: [], "rating-state": null, "cloudflare-preview-revision": 9,
};
const prepared: Prepared = {
  serverDraft: undefined, nextBase: { revision: 9, data: loadedData, parts: loadedParts },
  didRebase: false, committed: [], currentPublishedRatingState: null, resolvedLoadState: "ready",
  loadedData, loadedParts, navigation: undefined,
};

function setup(isStaticWorkspace: boolean, selection = "") {
  const setSelectedTournamentId = vi.fn((next: string | ((id: string) => string)) => {
    selection = typeof next === "function" ? next(selection) : next;
  });
  return { selection: () => selection, target: {
    isStaticWorkspace, savePartsDraft: vi.fn(), replacePartsDraftFromPublished: vi.fn(), isPartsDraftDirty: vi.fn(() => false),
    setDraftTokens: vi.fn(), setMasterDraftTokens: vi.fn(), setCurrentPage: vi.fn(), setSelectedTournamentId,
    setPendingCredentials: vi.fn(), setCommittedPlayers: vi.fn(), setPublishedRatingState: vi.fn(),
    setPartsData: vi.fn(), setPartsDirty: vi.fn(), setData: vi.fn(),
    setPublishedDraftBase: vi.fn(), setStatus: vi.fn(),
  } };
}

it("現行の大会一時保存を復元し、対象と確定原本の基準を同時に反映する", () => {
  const c = setup(true, "fixture-first");
  const next: Prepared = {
    ...prepared, didRebase: true, navigation: { page: "matches", id: "fixture-selected", token: "synthetic-token" },
  };
  expect(applyPreparedWorkspaceRefresh(next, c.target)).toBe("ready");
  expect(c.target.setDraftTokens).toHaveBeenCalledExactlyOnceWith({ "fixture-selected": "synthetic-token" });
  expect(c.target.setMasterDraftTokens).not.toHaveBeenCalled();
  expect(c.target.setCurrentPage).toHaveBeenCalledExactlyOnceWith("matches");
  expect(c.selection()).toBe("fixture-selected");
  expect(c.target.replacePartsDraftFromPublished).toHaveBeenCalledExactlyOnceWith(loadedParts);
  expect(c.target.setPublishedDraftBase).toHaveBeenCalledExactlyOnceWith(prepared.nextBase);
  expect(c.target.setStatus).toHaveBeenCalledWith(expect.stringContaining("最新の公開基準"));
});

it("現行のパーツ下書きだけは公開済みパーツに戻さず、一覧にある大会選択を保つ", () => {
  const c = setup(true, "fixture-selected");
  const next: Prepared = {
    ...prepared, navigation: { page: "parts", key: "parts:master", token: "synthetic-token" },
    serverDraft: { "draft-kind": "parts-drafts", "target-id": "master",
      document: { version: 1, "base-revision": 9, "draft-token": "synthetic-token", "saved-at": "fixture", payload: "{}" } },
  };
  applyPreparedWorkspaceRefresh(next, c.target);
  expect(c.target.savePartsDraft).toHaveBeenCalledExactlyOnceWith(loadedParts, "fixture");
  expect(c.target.replacePartsDraftFromPublished).not.toHaveBeenCalled();
  expect(c.target.setMasterDraftTokens).toHaveBeenCalledExactlyOnceWith({ "parts:master": "synthetic-token" });
  expect(c.target.setPendingCredentials).toHaveBeenCalledExactlyOnceWith([]);
  expect(c.selection()).toBe("fixture-selected");
});

it("旧方式の読込は基準・パーツの保存・未送信情報を上書きしない", () => {
  const c = setup(false, "missing");
  applyPreparedWorkspaceRefresh(prepared, c.target);
  expect(c.target.savePartsDraft).not.toHaveBeenCalled();
  expect(c.target.replacePartsDraftFromPublished).not.toHaveBeenCalled();
  expect(c.target.setPublishedDraftBase).not.toHaveBeenCalled();
  expect(c.target.setPendingCredentials).not.toHaveBeenCalled();
  expect(c.target.setData).toHaveBeenCalledExactlyOnceWith(loadedData);
  expect(c.selection()).toBe("fixture-first");
});
