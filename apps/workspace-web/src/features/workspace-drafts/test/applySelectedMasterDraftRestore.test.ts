import { expect, it, vi } from "vitest";
import { applySelectedMasterDraftRestore } from "../applySelectedMasterDraftRestore";
import { loadMasterDraft } from "../firestoreDrafts";
import { restoreSelectedMasterDraft } from "../restoreSelectedMasterDraft";

vi.mock("../firestoreDrafts", () => ({ loadMasterDraft: vi.fn() }));
vi.mock("@workspace/lib/workspaceWorkerClient", () => ({ recalculateWorkspaceInWorker: vi.fn() }));

type Options = Parameters<typeof applySelectedMasterDraftRestore>[0];
const data: Options["data"] = { players: [], notices: [], tournaments: [], "rating-state": null };
const parts = { version: 1, "updated-at": "fixture-time", categories: [], parts: [] };
function setup(kind: Options["kind"] = "player-drafts") {
  const options = {
    data, kind, summary: { id: "fixture", token: "token" },
    access: { uid: "fixture-user", role: "admin" as const }, committedPlayers: [], protectedPlayerIds: new Set<string>(),
    usedPartIds: new Set<string>(), isStaticWorkspace: true,
    loadConfirmedPlayers: vi.fn(async () => []), assertConfirmedRevision: vi.fn(async () => {}),
    captureCurrent: vi.fn<Options["captureCurrent"]>(() => () => true),
    assertCanManageGlobal: vi.fn(), runBusy: vi.fn<Options["runBusy"]>(async action => { await action(); }),
    restoreSelectedMasterDraft: vi.fn<Options["restoreSelectedMasterDraft"]>(async () => ({ kind: "player", data })),
    savePartsDraft: vi.fn<Options["savePartsDraft"]>(() => parts),
    setData: vi.fn<Options["setData"]>(), setPendingCredentials: vi.fn<Options["setPendingCredentials"]>(),
    setPartsData: vi.fn<Options["setPartsData"]>(), setPartsDirty: vi.fn<Options["setPartsDirty"]>(),
    setMasterDraftTokens: vi.fn<Options["setMasterDraftTokens"]>(),
  };
  return options;
}

it("選手の復元は今回の対象だけ旧一時認証情報を除き、他の記録とトークンを維持する", async () => {
  const options = setup();
  await applySelectedMasterDraftRestore(options);
  expect(options.assertCanManageGlobal).not.toHaveBeenCalled();
  expect(options.setData).toHaveBeenCalledExactlyOnceWith(data);
  const [remove] = options.setPendingCredentials.mock.calls[0];
  expect(typeof remove).toBe("function");
  const credentials = [{ "player-id": "fixture", "login-id": "fixture-id", password: "fixture-only" },
    { "player-id": "other", "login-id": "other-id", password: "other-fixture-only" }];
  if (typeof remove === "function") expect(remove(credentials)).toEqual([credentials[1]]);
  const [apply] = options.setMasterDraftTokens.mock.calls[0];
  if (typeof apply === "function") expect(apply({ other: "old" })).toEqual({ other: "old", "player-drafts:fixture": "token" });
});

it("パーツは保管された結果を画面に反映して未公開にする", async () => {
  const options = setup("parts-drafts");
  options.restoreSelectedMasterDraft.mockResolvedValueOnce({ kind: "parts", parts });
  const kept = { ...parts, "updated-at": "stored-fixture-time" };
  options.savePartsDraft.mockReturnValueOnce(kept);
  await applySelectedMasterDraftRestore(options);
  expect(options.assertCanManageGlobal).toHaveBeenCalledOnce();
  expect(options.savePartsDraft).toHaveBeenCalledExactlyOnceWith(parts, "fixture-time");
  expect(options.setPartsData).toHaveBeenCalledExactlyOnceWith(kept);
  expect(options.setPartsDirty).toHaveBeenCalledExactlyOnceWith(true);
  expect(options.setData).not.toHaveBeenCalled();
});

it("お知らせ復元は直前の一覧を基に選んだ1件だけ変更する", async () => {
  const options = setup("notice-drafts");
  const notice = { "notice-id": "fixture", title: "fixture title", url: "", "published-on": "2026-12-05", "created-at": "", "updated-at": "" };
  options.restoreSelectedMasterDraft.mockResolvedValueOnce({ kind: "notice", notice: null });
  await applySelectedMasterDraftRestore(options);
  const [apply] = options.setData.mock.calls[0];
  const ongoing = { ...data, notices: [notice, { ...notice, "notice-id": "other" }] };
  expect(typeof apply === "function" && apply(ongoing)).toEqual({ ...ongoing, notices: [ongoing.notices[1]] });
  expect(options.setPendingCredentials).not.toHaveBeenCalled();
});

it("旧方式、権限不足、または版が合わないときはトークンや画面を更新しない", async () => {
  const options = setup("notice-drafts");
  await expect(applySelectedMasterDraftRestore({ ...options, isStaticWorkspace: false })).rejects.toThrow("Cloudflare版専用");
  expect(options.restoreSelectedMasterDraft).not.toHaveBeenCalled();
  options.assertCanManageGlobal.mockImplementationOnce(() => { throw new Error("permission denied"); });
  await expect(applySelectedMasterDraftRestore(options)).rejects.toThrow("permission denied");
  expect(options.restoreSelectedMasterDraft).not.toHaveBeenCalled();
  options.restoreSelectedMasterDraft.mockRejectedValueOnce(new Error("revision changed"));
  await expect(applySelectedMasterDraftRestore(options)).rejects.toThrow("revision changed");
  expect(options.setMasterDraftTokens).not.toHaveBeenCalled();
  expect(options.setData).not.toHaveBeenCalled();
});

it("再読込で古くなった復元結果は端末のパーツとトークンに適用しない", async () => {
  const options = setup("parts-drafts");
  let current = true;
  options.captureCurrent.mockReturnValueOnce(() => current);
  options.restoreSelectedMasterDraft.mockImplementationOnce(async () => {
    await Promise.resolve();
    current = false;
    return { kind: "parts", parts };
  });
  await applySelectedMasterDraftRestore(options);
  expect(options.savePartsDraft).not.toHaveBeenCalled();
  expect(options.setPartsData).not.toHaveBeenCalled();
  expect(options.setMasterDraftTokens).not.toHaveBeenCalled();
  expect(options.runBusy.mock.calls[0][2]?.()).toBe(false);
});

it.each([
  { label: "比較値なしの旧下書き", revision: 0, metadata: {} },
  { label: "比較値ありの下書き", revision: 7, metadata: { "base-target-key": "same-parts" } },
])("$label: 古い一覧は端末反映前に拒否し、一覧再取得後だけ新トークンを記録する", async ({ revision, metadata }) => {
  const options = setup("parts-drafts");
  const source = { ...options, data: revision ? { ...data, "cloudflare-preview-revision": revision } : data, restoreSelectedMasterDraft };
  const document = {
    ...metadata, version: 1 as const, "record-id": options.summary.id, "base-revision": revision,
    "draft-token": "new-token", "saved-at": "fixture-time", payload: "{}",
  };
  const value = { kind: "parts" as const, parts };
  vi.mocked(loadMasterDraft)
    .mockResolvedValueOnce({ document, value })
    .mockResolvedValueOnce({ document: { ...document, "base-revision": revision + 1 }, value })
    .mockResolvedValueOnce({ document, value });

  await expect(applySelectedMasterDraftRestore(source)).rejects.toThrow("別端末で一時保存が更新");
  const refreshed = { ...source, summary: { ...options.summary, token: "new-token" } };
  await expect(applySelectedMasterDraftRestore(refreshed)).rejects.toThrow("公開リビジョンの異なる");
  expect(options.savePartsDraft).not.toHaveBeenCalled();
  expect(options.setPartsData).not.toHaveBeenCalled();
  expect(options.setPartsDirty).not.toHaveBeenCalled();
  expect(options.setMasterDraftTokens).not.toHaveBeenCalled();

  await applySelectedMasterDraftRestore(refreshed);
  expect(options.savePartsDraft).toHaveBeenCalledExactlyOnceWith(parts, parts["updated-at"]);
  expect(options.setMasterDraftTokens).toHaveBeenCalledOnce();
  const [apply] = options.setMasterDraftTokens.mock.calls[0];
  expect(typeof apply === "function" && apply({})).toEqual({ "parts-drafts:fixture": "new-token" });
});
