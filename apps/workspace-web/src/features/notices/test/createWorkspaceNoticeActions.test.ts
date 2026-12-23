import { expect, it, vi } from "vitest";
import type { NoticeEntry } from "@shared/types";
import { createWorkspaceNoticeActions } from "../createWorkspaceNoticeActions";

vi.mock("@shared/date", () => ({ currentTimestamp: () => "2026-12-01T00:00:00Z" }));
const own: NoticeEntry = {
  "notice-id": "fixture", "published-on": "2026-12-01", title: "変更前",
  url: "", "created-at": "2026-11-01T00:00:00Z", "updated-at": "2026-11-01T00:00:00Z",
};
const input = { ...own, title: "変更後の合成お知らせ" };

function setup(isStaticWorkspace: boolean) {
  let notices = [own];
  const editNotices = vi.fn((update: (previous: NoticeEntry[]) => NoticeEntry[]) => { notices = update(notices); });
  const persistMasterDraft = vi.fn(async () => "fixture-draft");
  const publishMasterDraft = vi.fn(async () => {});
  const setStatus = vi.fn();
  const assertCanManageGlobal = vi.fn();
  const captureCurrent = vi.fn(() => () => true);
  const runBusy = vi.fn(async (action: () => Promise<void>) => { await action(); });
  const actions = createWorkspaceNoticeActions({
    isStaticWorkspace, notices, editNotices, persistMasterDraft, publishMasterDraft,
    setStatus, assertCanManageGlobal, captureCurrent, runBusy,
  });
  return { actions, editNotices, persistMasterDraft, publishMasterDraft, setStatus, assertCanManageGlobal, runBusy, getNotices: () => notices };
}

it("旧方式では端末だけを更新し、発行済みの識別子と登録日を残す", async () => {
  const t = setup(false);
  await t.actions.handleSaveNotice(input, true);
  expect(t.getNotices()).toEqual([{ ...own, title: input.title, "updated-at": "2026-12-01T00:00:00Z" }]);
  await t.actions.handleDeleteNotice("fixture");
  expect(t.getNotices()).toEqual([]);
  expect(t.setStatus.mock.calls).toEqual([
    ["お知らせを端末内へ保存しました。公開から反映してください。"],
    ["お知らせを端末内から削除しました。公開から反映してください。"],
  ]);
  expect(t.persistMasterDraft).not.toHaveBeenCalled();
  expect(t.publishMasterDraft).not.toHaveBeenCalled();
});

it("公開を指定した保存だけで今回のトークンを渡し、削除は一時保存までに留める", async () => {
  const t = setup(true);
  await t.actions.handleSaveNotice(input, true);
  expect(t.persistMasterDraft).toHaveBeenCalledExactlyOnceWith("fixture", { kind: "notice",
    notice: { ...own, title: input.title, "updated-at": "2026-12-01T00:00:00Z" } }, expect.any(Function));
  expect(t.publishMasterDraft).toHaveBeenCalledExactlyOnceWith("fixture-draft");
  await t.actions.handleDeleteNotice("fixture");
  expect(t.persistMasterDraft).toHaveBeenLastCalledWith("fixture", { kind: "notice", notice: null }, expect.any(Function));
  expect(t.publishMasterDraft).toHaveBeenCalledOnce();
  expect(t.getNotices()).toEqual([]);
});

it("拒否されれば端末、一時保存、公開をどれも始めない", async () => {
  const t = setup(true);
  t.assertCanManageGlobal.mockImplementation(() => { throw new Error("合成の操作拒否"); });
  await expect(t.actions.handleSaveNotice(input, true)).rejects.toThrow("合成の操作拒否");
  await expect(t.actions.handleDeleteNotice("fixture")).rejects.toThrow("合成の操作拒否");
  expect(t.editNotices).not.toHaveBeenCalled();
  expect(t.runBusy).not.toHaveBeenCalled();
  expect(t.persistMasterDraft).not.toHaveBeenCalled();
  expect(t.publishMasterDraft).not.toHaveBeenCalled();
});
