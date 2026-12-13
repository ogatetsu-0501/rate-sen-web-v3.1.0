import type { WorkspacePageKey } from "@workspace/features/workspace-navigation/navigation";
import type { Dispatch, SetStateAction } from "react";
import { expect, it, vi } from "vitest";
import type { TournamentRecord, WorkspaceAccess } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import type { AdminUserSummary } from "../../admin-users/types";
import { replaceTournamentBundle } from "../../../app/workspaceModel";
import { createWorkspaceTournamentActions } from "../createWorkspaceTournamentActions";
import { createPreliminaryMatches } from "../tournamentEditingModel";
import type { TournamentUpdateInput } from "../types";

const stamp = "2026-12-08T04:00:00Z";
const access: WorkspaceAccess = { uid: "fixture-manager", role: "super-admin" };
const update: TournamentUpdateInput = {
  "tournament-id": "fixture", "tournament-name": "合成大会", "held-on": "2026-12-08",
  "participant-ids": ["p1", "p2", "p3"], "tournament-format": "league-only", "tournament-seed-player-ids": [],
  "preliminary-league-count": 1, "preliminary-match-count": 2, "preliminary-match-counts-by-league-size": {},
  "preliminary-groups": { A: ["p1", "p2", "p3"] }, "grants-next-placement-rating-protection": false,
  "finals-advance-mode": "standard", "finals-third-place-match": true, "collect-bey-data": true,
  "placement-player-ids": ["p1", "p2", "p3"],
};
const source: TournamentRecord = {
  ...update, "group-janken-orders": {}, "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": stamp,
  "bey-entries": {}, "finalized-at": stamp, "created-at": stamp, "updated-at": stamp, revision: 1,
  "created-by-uid": "fixture-creator", "owner-uid": "fixture-original",
};
const bundle = { tournament: source, matches: createPreliminaryMatches(source, stamp) };
const nextOwner: AdminUserSummary = { uid: "fixture-owner", "login-id": "", "player-id": "fixture-player", role: "admin", enabled: true };

function setup(hasActiveDraft = false) {
  const data: WorkspaceData = { players: [], tournaments: [bundle], notices: [], "rating-state": null };
  let current = data;
  const setData = vi.fn<Dispatch<SetStateAction<WorkspaceData>>>(value => {
    current = typeof value === "function" ? value(current) : value;
  });
  const setSelectedTournamentId = vi.fn<(id: string) => void>();
  const setCurrentPage = vi.fn<(page: WorkspacePageKey) => void>();
  const assertCanManageGlobal = vi.fn(), assertCanEditTournament = vi.fn();
  let refreshed = false;
  const invalidate = () => { refreshed = true; };
  const captureCurrent = () => () => !refreshed;
  const runBusy = vi.fn(async (action: () => Promise<void>, _message: string, _isCurrent?: () => boolean) => { await action(); });
  const recalculateWorkspaceInWorker = vi.fn(async (data: WorkspaceData) => data);
  const listAdminUsers = vi.fn(async (): Promise<AdminUserSummary[]> => [nextOwner]);
  const actions = createWorkspaceTournamentActions({
    captureCurrent,
    access, isStaticWorkspace: true, hasActiveDraft, data, selectedTournamentId: "fixture", setData,
    setSelectedTournamentId, setCurrentPage, assertCanManageGlobal, assertCanEditTournament,
    runBusy, replaceTournamentBundle, recalculateWorkspaceInWorker, listAdminUsers,
  });
  return { actions, invalidate, data, setData, setSelectedTournamentId, setCurrentPage, assertCanManageGlobal, assertCanEditTournament,
    runBusy, recalculateWorkspaceInWorker, listAdminUsers, current: () => current };
}

it("別の下書きがあると新規大会を作らず、なければ作成者を記録して採点画面へ進む", async () => {
  const blocked = setup(true);
  await expect(blocked.actions.handleCreateTournament(bundle)).rejects.toThrow("一時保存を確定または破棄");
  expect(blocked.setData).not.toHaveBeenCalled();

  const t = setup();
  const newBundle = { ...bundle, tournament: { ...source, "tournament-id": "fixture-new" } };
  await t.actions.handleCreateTournament(newBundle);
  expect(t.current().tournaments[0].tournament).toMatchObject({
    "tournament-id": "fixture-new", "created-by-uid": access.uid, "owner-uid": access.uid, "manager-uids": [],
  });
  expect(t.setSelectedTournamentId).toHaveBeenCalledExactlyOnceWith("fixture-new");
  expect(t.setCurrentPage).toHaveBeenCalledExactlyOnceWith("matches");
  expect(t.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
});

it("主担当の変更は管理者確認の後だけ読み取り、作成者・対戦・順位を保つ", async () => {
  const input = { "tournament-id": "fixture", "owner-uid": "fixture-owner", "manager-uids": [] };
  const t = setup();
  t.assertCanManageGlobal.mockImplementationOnce(() => { throw new Error("合成の権限拒否"); });
  await expect(t.actions.handleUpdateTournamentManagers(input)).rejects.toThrow("合成の権限拒否");
  expect(t.listAdminUsers).not.toHaveBeenCalled();
  expect(t.setData).not.toHaveBeenCalled();

  await t.actions.handleUpdateTournamentManagers(input);
  expect(t.listAdminUsers).toHaveBeenCalledOnce();
  expect(t.current().tournaments[0].tournament).toMatchObject({
    "owner-uid": "fixture-owner", "created-by-uid": source["created-by-uid"],
    "placement-player-ids": source["placement-player-ids"], revision: 2,
  });
  expect(t.current().tournaments[0].matches).toBe(bundle.matches);
  expect(t.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
});

it("確定大会の名称だけでは再計算せず、日付変更と削除では再計算する", async () => {
  const nameOnly = setup();
  await nameOnly.actions.handleUpdateTournament({ ...update, "tournament-name": "合成の新名称" });
  expect(nameOnly.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  expect(nameOnly.current().tournaments[0].tournament["tournament-name"]).toBe("合成の新名称");

  const date = setup();
  await date.actions.handleUpdateTournament({ ...update, "held-on": "2026-12-09" });
  expect(date.assertCanEditTournament).toHaveBeenCalledExactlyOnceWith(source);
  expect(date.recalculateWorkspaceInWorker).toHaveBeenCalledOnce();
  expect(date.current().tournaments[0].tournament["held-on"]).toBe("2026-12-09");

  const removed = setup();
  await removed.actions.handleDeleteTournament(bundle);
  expect(removed.recalculateWorkspaceInWorker).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tournaments: [] }));
  expect(removed.setSelectedTournamentId).toHaveBeenCalledExactlyOnceWith("");
  expect(removed.current().tournaments).toEqual([]);
});

it.each(["開催日変更", "確定大会の削除"] as const)("%sの再計算後に古いデータで画面を上書きしない", async (operation) => {
  const t = setup();
  t.recalculateWorkspaceInWorker.mockImplementationOnce(async next => {
    await Promise.resolve();
    t.invalidate();
    return next;
  });
  await (operation === "開催日変更" ? t.actions.handleUpdateTournament({ ...update, "held-on": "2026-12-09" }) : t.actions.handleDeleteTournament(bundle));
  expect(t.recalculateWorkspaceInWorker).toHaveBeenCalledOnce();
  expect(t.setData).not.toHaveBeenCalled();
  expect(t.setSelectedTournamentId).not.toHaveBeenCalled();
  expect(t.runBusy.mock.calls[0][2]?.()).toBe(false);
});

it("担当一覧の確認中に再読込したら古い大会情報を適用しない", async () => {
  const t = setup();
  t.listAdminUsers.mockImplementationOnce(async () => {
    await Promise.resolve();
    t.invalidate();
    return [nextOwner];
  });
  await t.actions.handleUpdateTournamentManagers({ "tournament-id": "fixture", "owner-uid": "fixture-owner", "manager-uids": [] });
  expect(t.listAdminUsers).toHaveBeenCalledOnce();
  expect(t.setData).not.toHaveBeenCalled();
  expect(t.runBusy.mock.calls[0][2]?.()).toBe(false);
});
