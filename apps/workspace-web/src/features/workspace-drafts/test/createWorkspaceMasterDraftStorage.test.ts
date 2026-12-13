import { expect, it, vi } from "vitest";
import { createWorkspaceMasterDraftStorage } from "../createWorkspaceMasterDraftStorage";
import type { MasterDraftDocument, MasterDraftValue } from "../types";

type Options = Parameters<typeof createWorkspaceMasterDraftStorage>[0];
const n: MasterDraftValue = { kind: "notice", notice: null };
const document: MasterDraftDocument = {
  version: 1, "record-id": "n1", "base-revision": 7,
  "draft-token": "new-token", "saved-at": "2026-12-01T00:00:00Z", payload: "{}",
};
function setup(overrides: Partial<Options> = {}) {
  const options = {
    uid: "fixture-user", isStaticWorkspace: true, baseRevision: 7,
    masterDraftTokens: { "notice-drafts:n1": "prior-token" },
    assertCanManageGlobal: vi.fn(), currentDraftTargetKey: vi.fn<Options["currentDraftTargetKey"]>(async () => "target-key"),
    saveMasterDraft: vi.fn<Options["saveMasterDraft"]>(async () => document),
    loadMasterDrafts: vi.fn<Options["loadMasterDrafts"]>(async () => [{ document, value: n }]),
    setMasterDraftTokens: vi.fn<Options["setMasterDraftTokens"]>(), setActiveDraft: vi.fn<Options["setActiveDraft"]>(),
  };
  return { options, actions: createWorkspaceMasterDraftStorage({ ...options, ...overrides }) };
}

it("照合済みの版・対象・旧トークンを保存し、今回のトークンだけを返す", async () => {
  const { options, actions } = setup();
  await expect(actions.persistMasterDraft("n1", n)).resolves.toBe("new-token");
  expect(options.currentDraftTargetKey).toHaveBeenCalledWith("notice-drafts", "n1", 7);
  expect(options.saveMasterDraft).toHaveBeenCalledExactlyOnceWith({
    uid: "fixture-user", id: "n1", value: n, baseRevision: 7, baseTargetKey: "target-key", expectedToken: "prior-token",
  });
  const [apply] = options.setMasterDraftTokens.mock.calls[0];
  expect(typeof apply === "function" && apply({ other: "kept" })).toEqual({ other: "kept", "notice-drafts:n1": "new-token" });
  expect(options.setActiveDraft).toHaveBeenCalledExactlyOnceWith({ "draft-kind": "notice-drafts", "target-id": "n1", document });
});

it("別の下書きが編集中、または旧方式なら確定基準の取得と保存を始めない", async () => {
  const active = setup({ activeDraft: { "draft-kind": "notice-drafts", "target-id": "n2", document } });
  await expect(active.actions.persistMasterDraft("n1", n)).rejects.toThrow("別の一時保存");
  expect(active.options.currentDraftTargetKey).not.toHaveBeenCalled();
  expect(active.options.saveMasterDraft).not.toHaveBeenCalled();
  const legacy = setup({ isStaticWorkspace: false });
  await expect(legacy.actions.handleLoadMasterDrafts("notice-drafts")).rejects.toThrow("Cloudflare版専用");
  expect(legacy.options.loadMasterDrafts).not.toHaveBeenCalled();
});

it("確認中に古くなった保存を開始せず、保存中に古くなったら状態に反映しない", async () => {
  const { options, actions } = setup();
  await expect(actions.persistMasterDraft("n1", n, () => false)).resolves.toBe("");
  expect(options.saveMasterDraft).not.toHaveBeenCalled();
  let current = true;
  options.saveMasterDraft.mockImplementationOnce(async () => { current = false; return document; });
  await expect(actions.persistMasterDraft("n1", n, () => current)).resolves.toBe("");
  expect(options.setMasterDraftTokens).not.toHaveBeenCalled();
  expect(options.setActiveDraft).not.toHaveBeenCalled();
});

it("本人の一覧には選択に必要な項目だけを返し、選手以外は管理権限を確認する", async () => {
  const { options, actions } = setup();
  await expect(actions.handleLoadMasterDrafts("notice-drafts")).resolves.toEqual([
    { id: "n1", name: "削除予定：n1", heldOn: "", savedAt: document["saved-at"], token: "new-token" },
  ]);
  expect(options.loadMasterDrafts).toHaveBeenCalledExactlyOnceWith("fixture-user", "notice-drafts");
  expect(options.assertCanManageGlobal).toHaveBeenCalledTimes(1);
  await actions.handleLoadMasterDrafts("player-drafts");
  expect(options.assertCanManageGlobal).toHaveBeenCalledTimes(1);
  options.assertCanManageGlobal.mockImplementationOnce(() => { throw new Error("role denied"); });
  await expect(actions.persistMasterDraft("n1", n)).rejects.toThrow("role denied");
  expect(options.saveMasterDraft).not.toHaveBeenCalled();
});
