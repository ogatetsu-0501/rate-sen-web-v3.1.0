import type { Dispatch, SetStateAction } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PRELIMINARY_ROUND } from "@shared/constants";
import type { MatchRecord, TournamentRecord } from "@shared/types";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import { replaceTournamentBundle } from "../../../app/workspaceModel";
import { createWorkspaceMatchActions } from "../createWorkspaceMatchActions";
import { applyWorkspaceMatchResult, finalizeWorkspacePreliminary, finalizeWorkspaceTournament } from "../workspaceMatchChanges";

vi.mock("../workspaceMatchChanges", () => ({
  applyWorkspaceMatchResult: vi.fn(),
  finalizeWorkspacePreliminary: vi.fn(),
  finalizeWorkspaceTournament: vi.fn(),
}));
const match: MatchRecord = {
  "match-id": "m1", "player-1-management-id": "p1", "player-2-management-id": "p2",
  "player-1-score": 4, "player-2-score": 1, "round-name": PRELIMINARY_ROUND,
  "group-name": "A", "is-forfeit": false, "match-order": 1, status: "completed",
  "created-at": "", "updated-at": "",
};
const tournament: TournamentRecord = {
  "tournament-id": "fixture", "tournament-name": "合成大会", "held-on": "2026-12-08",
  "participant-ids": ["p1", "p2"], "preliminary-league-count": 1, "preliminary-match-count": 1,
  "finals-advance-mode": "standard", "preliminary-groups": { A: ["p1", "p2"] },
  "group-janken-orders": {}, "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "",
  "placement-player-ids": [], "bey-entries": {}, "finalized-at": "", "created-at": "", "updated-at": "",
  "created-by-uid": "fixture-creator", revision: 1,
};
const source: TournamentBundle = { tournament, matches: [] };

function setup(bundle: TournamentBundle = source) {
  const data: WorkspaceData = { players: [], tournaments: [bundle], notices: [], "rating-state": null };
  let current = data;
  const setData = vi.fn<Dispatch<SetStateAction<WorkspaceData>>>(value => {
    current = typeof value === "function" ? value(current) : value;
  });
  const assertCanEditTournament = vi.fn();
  const recalculateWorkspaceInWorker = vi.fn(async (next: WorkspaceData) => next);
  let refreshed = false;
  const invalidate = () => { refreshed = true; };
  const captureCurrent = () => () => !refreshed;
  const runBusy = vi.fn(async (action: () => Promise<void>, _message: string, _isCurrent?: () => boolean) => { await action(); });
  const actions = createWorkspaceMatchActions({
    captureCurrent,
    data, setData, assertCanEditTournament, replaceTournamentBundle, recalculateWorkspaceInWorker, runBusy,
  });
  return { actions, invalidate, setData, assertCanEditTournament, recalculateWorkspaceInWorker, runBusy, current: () => current };
}

afterEach(() => vi.resetAllMocks());

it("未確定の試合は現在の端末データに反映し、他大会のレートを再計算しない", async () => {
  const t = setup();
  const next = { ...source, matches: [match] };
  vi.mocked(applyWorkspaceMatchResult).mockReturnValueOnce(next);
  await t.actions.handleSaveMatch("fixture", match);
  expect(t.assertCanEditTournament).toHaveBeenCalledExactlyOnceWith(tournament);
  expect(applyWorkspaceMatchResult).toHaveBeenCalledExactlyOnceWith(source, match);
  expect(t.setData.mock.calls[0][0]).toBeTypeOf("function");
  expect(t.current().tournaments).toEqual([next]);
  expect(t.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  expect(t.runBusy.mock.calls[0][1]).toContain("端末内");
});

it("確定済み結果の修正は再計算したものだけを反映する", async () => {
  const closed = { ...source, tournament: { ...tournament, "finalized-at": "fixture-final" } };
  const t = setup(closed);
  const next = { ...closed, matches: [match] };
  vi.mocked(applyWorkspaceMatchResult).mockReturnValueOnce(next);
  await t.actions.handleSaveMatch("fixture", match);
  expect(t.recalculateWorkspaceInWorker).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tournaments: [next] }));
  expect(t.setData.mock.calls[0][0]).not.toBeTypeOf("function");
  expect(t.current().tournaments).toEqual([next]);
  expect(t.runBusy.mock.calls[0][1]).toContain("再計算");
});

it("予選確定だけではレート計算をせず、総当たり終了メッセージを分ける", async () => {
  const t = setup();
  const league = { ...tournament, "tournament-format": "league-only" as const };
  vi.mocked(finalizeWorkspacePreliminary).mockReturnValueOnce({ tournament: league, matches: [match] });
  await t.actions.handleFinalizePreliminary(league, [match]);
  expect(finalizeWorkspacePreliminary).toHaveBeenCalledExactlyOnceWith(source, league, [match]);
  expect(t.runBusy.mock.calls[0][1]).toContain("総当たり順位");
  expect(t.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
});

it("大会確定は編集権限がある場合だけ計算と状態更新へ進む", async () => {
  const t = setup();
  t.assertCanEditTournament.mockImplementationOnce(() => { throw new Error("合成の権限拒否"); });
  await expect(t.actions.handleFinalizeTournament(source)).rejects.toThrow("合成の権限拒否");
  expect(finalizeWorkspaceTournament).not.toHaveBeenCalled();
  expect(t.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  expect(t.setData).not.toHaveBeenCalled();

  const next = { ...source, tournament: { ...tournament, "finalized-at": "fixture-final" } };
  vi.mocked(finalizeWorkspaceTournament).mockReturnValueOnce(next);
  await t.actions.handleFinalizeTournament(source);
  expect(t.recalculateWorkspaceInWorker).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tournaments: [next] }));
  expect(t.current().tournaments).toEqual([next]);
});

it.each(["確定済み試合の修正", "大会確定"] as const)("%sの再計算が再読込後に戻っても反映しない", async (operation) => {
  const closed = { ...source, tournament: { ...tournament, "finalized-at": "fixture-final" } };
  const t = setup(closed);
  vi.mocked(applyWorkspaceMatchResult).mockReturnValueOnce({ ...closed, matches: [match] });
  vi.mocked(finalizeWorkspaceTournament).mockReturnValueOnce({ ...closed, matches: [match] });
  t.recalculateWorkspaceInWorker.mockImplementationOnce(async next => {
    await Promise.resolve();
    t.invalidate();
    return next;
  });
  await (operation === "大会確定" ? t.actions.handleFinalizeTournament(closed) : t.actions.handleSaveMatch("fixture", match));
  expect(t.recalculateWorkspaceInWorker).toHaveBeenCalledOnce();
  expect(t.setData).not.toHaveBeenCalled();
  expect(t.runBusy.mock.calls[0][2]?.()).toBe(false);
});
