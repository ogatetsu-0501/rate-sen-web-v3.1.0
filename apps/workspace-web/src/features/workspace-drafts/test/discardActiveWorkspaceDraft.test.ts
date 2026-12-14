import { expect, it, vi } from "vitest";
import { discardActiveWorkspaceDraft } from "../discardActiveWorkspaceDraft";
import type { ActiveWorkspaceDraft, DraftCleanupResult } from "../types";

const draft: ActiveWorkspaceDraft = {
  "draft-kind": "tournament-drafts",
  "target-id": "synthetic",
  document: { version: 1, "base-revision": 3, "draft-token": "synthetic-token", "saved-at": "synthetic-time", payload: "{}" },
};

function setup() {
  return {
    scope: { isStaticWorkspace: true, activeDraft: draft, uid: "synthetic-operator" },
    confirmDiscard: vi.fn(() => true),
    deleteMatchingDraft: vi.fn(async (): Promise<DraftCleanupResult> => "deleted"),
    refreshData: vi.fn(async () => {}),
    setIsBusy: vi.fn(),
    setError: vi.fn(),
  };
}

it.each([
  { isStaticWorkspace: false, activeDraft: draft },
  { isStaticWorkspace: true, activeDraft: undefined },
  { isStaticWorkspace: true, activeDraft: { ...draft, "is-publishing": true } },
])("対象外または公開中は確認も破棄も始めない %#", async patch => {
  const options = setup();
  await discardActiveWorkspaceDraft({ ...options, scope: { ...options.scope, ...patch } });
  expect(options.confirmDiscard).not.toHaveBeenCalled();
  expect(options.deleteMatchingDraft).not.toHaveBeenCalled();
  expect(options.refreshData).not.toHaveBeenCalled();
  expect(options.setIsBusy).not.toHaveBeenCalled();
});

it("確認で取り消した場合は破棄しない", async () => {
  const options = setup();
  options.confirmDiscard.mockReturnValue(false);
  await discardActiveWorkspaceDraft(options);
  expect(options.confirmDiscard).toHaveBeenCalledOnce();
  expect(options.deleteMatchingDraft).not.toHaveBeenCalled();
  expect(options.refreshData).not.toHaveBeenCalled();
});

it.each(["deleted", "missing"] as const)("照合後の結果が %s のときにだけ再読込する", async result => {
  const options = setup();
  options.deleteMatchingDraft.mockResolvedValue(result);
  await discardActiveWorkspaceDraft(options);
  expect(options.deleteMatchingDraft).toHaveBeenCalledExactlyOnceWith({
    uid: options.scope.uid, collection: "tournament-drafts", id: "synthetic", expected: draft.document,
  });
  expect(options.refreshData).toHaveBeenCalledOnce();
  expect(options.setIsBusy.mock.calls).toEqual([[true], [false]]);
});

it("別端末の変更があれば再試行・再読込せずに知らせる", async () => {
  const options = setup();
  options.deleteMatchingDraft.mockResolvedValue("changed");
  await discardActiveWorkspaceDraft(options);
  expect(options.deleteMatchingDraft).toHaveBeenCalledOnce();
  expect(options.refreshData).not.toHaveBeenCalled();
  expect(options.setError).toHaveBeenLastCalledWith("別端末で更新されています。再読み込みしてください。");
  expect(options.setIsBusy).toHaveBeenLastCalledWith(false);
});

it("失敗しても操作中表示を解除し、同じ削除を自動再試行しない", async () => {
  const options = setup();
  options.deleteMatchingDraft.mockRejectedValue(undefined);
  await discardActiveWorkspaceDraft(options);
  expect(options.deleteMatchingDraft).toHaveBeenCalledOnce();
  expect(options.refreshData).not.toHaveBeenCalled();
  expect(options.setError).toHaveBeenLastCalledWith("一時保存を破棄できませんでした。");
  expect(options.setIsBusy).toHaveBeenLastCalledWith(false);
});
