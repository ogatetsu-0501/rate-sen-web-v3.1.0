import { expect, it, vi } from "vitest";
import type { WorkspaceAccess } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { workspacePlayer } from "@workspace/test/fixtures/workspacePlayer";
import { createWorkspacePlayerActions } from "../createWorkspacePlayerActions";

const original = { ...workspacePlayer("p1", "合成の選手"), "created-by-uid": "fixture-owner" };
const edited = { ...original, "player-name": "合成の編集", "created-by-uid": "入力内の値" };
const data: WorkspaceData = { players: [original], tournaments: [], notices: [], "rating-state": null };

function setup(access: WorkspaceAccess = { uid: "fixture-owner", role: "super-admin" }) {
  let current = true;
  const recalculateWorkspaceInWorker = vi.fn(async (next: WorkspaceData) => next);
  const persistMasterDraft = vi.fn(async () => "fixture-draft-token");
  const handlePublishMasterDraft = vi.fn(async () => {});
  const applyPlayersToFirebase = vi.fn(async () => [original]);
  const setData = vi.fn(), setError = vi.fn();
  const actions = createWorkspacePlayerActions({
    access, data, committedPlayers: [original], protectedPlayerIds: new Set(), unsyncedPlayerIds: ["p1"],
    pendingCredentials: [], isStaticWorkspace: true, captureCurrent: () => () => current,
    recalculateWorkspaceInWorker, applyPlayersToFirebase,
    runBusy: async action => { await action(); }, persistMasterDraft, handlePublishMasterDraft,
    setData, setError, setPendingCredentials: vi.fn(), setCommittedPlayers: vi.fn(), setStatus: vi.fn(),
  });
  return { actions, recalculateWorkspaceInWorker, persistMasterDraft, handlePublishMasterDraft,
    applyPlayersToFirebase, setData, setError, invalidate: () => { current = false; } };
}

it("入力で作成者を変えず、明示的な公開には同じ保存で得たトークンを使う", async () => {
  const t = setup();
  await t.actions.handleSavePlayerDraft(edited, null, true);
  expect(t.persistMasterDraft).toHaveBeenCalledExactlyOnceWith("p1", expect.objectContaining({
    kind: "player", player: expect.objectContaining({ "created-by-uid": "fixture-owner", "player-name": "合成の編集" }),
  }), expect.any(Function));
  expect(t.setData).toHaveBeenCalledWith(expect.objectContaining({
    players: [expect.objectContaining({ "created-by-uid": "fixture-owner", "player-name": "合成の編集" })],
  }));
  expect(t.handlePublishMasterDraft).toHaveBeenCalledExactlyOnceWith("fixture-draft-token");
});

it("旧計算が再読込後に返っても保存や公開を始めない", async () => {
  const t = setup();
  let finish!: (result: WorkspaceData) => void;
  t.recalculateWorkspaceInWorker.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const saving = t.actions.handleSavePlayerDraft(edited, null, true);
  t.invalidate();
  finish(data);
  await saving;
  expect(t.persistMasterDraft).not.toHaveBeenCalled();
  expect(t.handlePublishMasterDraft).not.toHaveBeenCalled();
  expect(t.setData).not.toHaveBeenCalled();
});

it("他の管理者の選手の編集と、現行モードでの旧Firestore反映を開始しない", async () => {
  const t = setup({ uid: "fixture-other", role: "admin" });
  await expect(t.actions.handleSavePlayerDraft(edited, null, true)).rejects.toThrow("編集権限");
  await t.actions.handleApplyPlayers();
  expect(t.recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  expect(t.persistMasterDraft).not.toHaveBeenCalled();
  expect(t.applyPlayersToFirebase).not.toHaveBeenCalled();
  expect(t.setError).toHaveBeenCalledWith("Cloudflare版の個別確定処理は準備中です。");
});

it("確定選手の削除は一時保存で得た同じトークンで公開する", async () => {
  const t = setup();
  await t.actions.handleDeletePlayerDraft("p1");
  expect(t.persistMasterDraft).toHaveBeenCalledWith("p1", expect.objectContaining({ kind: "player", player: null }), expect.any(Function));
  expect(t.handlePublishMasterDraft).toHaveBeenCalledExactlyOnceWith("fixture-draft-token");
  expect(t.applyPlayersToFirebase).not.toHaveBeenCalled();
});
