import { workspaceEmptyParts } from "@workspace/test/fixtures/workspaceParts";
import { expect, it, vi } from "vitest";
import { workspaceTournament } from "@workspace/test/fixtures/workspaceTournament";
import { applyTerminalRestoreSnapshot } from "../applyTerminalRestoreSnapshot";
import type { loadTerminalRestoreSnapshot } from "../loadTerminalRestoreSnapshot";

type Snapshot = Awaited<ReturnType<typeof loadTerminalRestoreSnapshot>>;

function setup(isStaticWorkspace = true) {
  return {
    isStaticWorkspace, replacePartsDraftFromPublished: vi.fn(),
    setPublishedDraftBase: vi.fn(), setCommittedPlayers: vi.fn(),
    setPublishedRatingState: vi.fn(), setPartsData: vi.fn(), setPartsDirty: vi.fn(),
    setPendingCredentials: vi.fn(), setData: vi.fn(), setSelectedTournamentId: vi.fn(),
  };
}

const first = workspaceTournament({ "tournament-id": "synthetic-first", "tournament-name": "合成大会1", "held-on": "2026-12-01", "participant-ids": [] });
const second = workspaceTournament({ "tournament-id": "synthetic-second", "tournament-name": "合成大会2", "held-on": "2026-12-02", "participant-ids": [] });
const publishedParts: Snapshot["publishedParts"] = workspaceEmptyParts("fixture");
const restoredData: Snapshot["restoredData"] = {
  players: [], tournaments: [{ tournament: first, matches: [] }, { tournament: second, matches: [] }],
  notices: [], "rating-state": null, "cloudflare-preview-revision": 7,
};

it("現行方式は復元した確定版を次の保存基準と画面へ同じ順序で反映する", () => {
  const target = setup();
  applyTerminalRestoreSnapshot({ restoredData, publishedParts }, target);
  expect(target.setPublishedDraftBase).toHaveBeenCalledExactlyOnceWith({ revision: 7, data: restoredData, parts: publishedParts });
  expect(target.replacePartsDraftFromPublished).toHaveBeenCalledExactlyOnceWith(publishedParts);
  expect(target.setCommittedPlayers).toHaveBeenCalledExactlyOnceWith(restoredData.players);
  expect(target.setPublishedRatingState).toHaveBeenCalledExactlyOnceWith(restoredData["rating-state"]);
  expect(target.setPartsData).toHaveBeenCalledExactlyOnceWith(publishedParts);
  expect(target.setPartsDirty).toHaveBeenCalledExactlyOnceWith(false);
  expect(target.setPendingCredentials).toHaveBeenCalledExactlyOnceWith([]);
  expect(target.setData).toHaveBeenCalledExactlyOnceWith(restoredData);
  expect(target.setSelectedTournamentId).toHaveBeenCalledExactlyOnceWith("synthetic-first");
  const order = Object.values(target).filter(value => typeof value !== "boolean")
    .map(method => method.mock.invocationCallOrder[0]);
  expect(order).toEqual([...order].sort((a, b) => a - b));
});

it("旧方式は公開版の基準値を更新せず、空の大会一覧は未選択にする", () => {
  const target = setup(false);
  const data = { ...restoredData, tournaments: [], "cloudflare-preview-revision": undefined };
  applyTerminalRestoreSnapshot({ restoredData: data, publishedParts }, target);
  expect(target.setPublishedDraftBase).not.toHaveBeenCalled();
  expect(target.setSelectedTournamentId).toHaveBeenCalledExactlyOnceWith("");
  expect(target.setData).toHaveBeenCalledExactlyOnceWith(data);
});
