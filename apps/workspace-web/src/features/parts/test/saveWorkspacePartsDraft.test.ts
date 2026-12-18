import { afterEach, expect, it, vi } from "vitest";
import type { PartsData } from "@shared/types";
import { savePartsDraft } from "../partsStore";
import { saveWorkspacePartsDraft } from "../saveWorkspacePartsDraft";

vi.mock("@shared/date", () => ({ currentTimestamp: () => "2026-12-01T00:00:00Z" }));
vi.mock("../partsStore", () => ({ savePartsDraft: vi.fn((parts: PartsData) => parts) }));

const example: PartsData = { version: 1, "updated-at": "fixture-initial", parts: [], categories: [] };
const updated: PartsData = { ...example, "updated-at": "2026-12-01T00:00:00Z" };
function setup(isStaticWorkspace: boolean, shouldPublish: boolean) {
  let current = true;
  const persistMasterDraft = vi.fn(async () => "fixture-draft-token");
  const publishMasterDraft = vi.fn(async () => {});
  const setPartsData = vi.fn(), setPartsDirty = vi.fn(), setStatus = vi.fn();
  const assertCanManageGlobal = vi.fn();
  const options = {
    nextPartsData: example, shouldPublish, isStaticWorkspace, assertCanManageGlobal,
    captureCurrent: () => () => current,
    runBusy: async (action: () => Promise<void>, _message: string, isCurrent: () => boolean) => { if (isCurrent()) await action(); },
    persistMasterDraft, publishMasterDraft, setPartsData, setPartsDirty, setStatus,
  };
  return { options, persistMasterDraft, publishMasterDraft, setPartsData, setPartsDirty, setStatus, assertCanManageGlobal,
    invalidate: () => { current = false; } };
}

afterEach(() => vi.mocked(savePartsDraft).mockClear());

it("旧方式では端末だけ保存してパーツ編集中を表示する", async () => {
  const t = setup(false, true);
  await saveWorkspacePartsDraft(t.options);
  expect(savePartsDraft).toHaveBeenCalledExactlyOnceWith(example);
  expect(t.setPartsData).toHaveBeenCalledExactlyOnceWith(example);
  expect(t.setPartsDirty).toHaveBeenCalledExactlyOnceWith(true);
  expect(t.setStatus).toHaveBeenCalledWith(expect.stringContaining("端末内"));
  expect(t.persistMasterDraft).not.toHaveBeenCalled();
  expect(t.publishMasterDraft).not.toHaveBeenCalled();
});

it.each([false, true])("現行方式では同じ保存結果を使い、公開の指定がある場合だけ公開する (%s)", async shouldPublish => {
  const t = setup(true, shouldPublish);
  await saveWorkspacePartsDraft(t.options);
  expect(t.persistMasterDraft).toHaveBeenCalledExactlyOnceWith("master", { kind: "parts", parts: updated }, expect.any(Function));
  expect(savePartsDraft).toHaveBeenCalledExactlyOnceWith(updated, updated["updated-at"]);
  expect(t.setPartsData).toHaveBeenCalledExactlyOnceWith(updated);
  expect(t.setPartsDirty).toHaveBeenCalledExactlyOnceWith(true);
  if (shouldPublish) expect(t.publishMasterDraft).toHaveBeenCalledExactlyOnceWith("fixture-draft-token");
  else expect(t.publishMasterDraft).not.toHaveBeenCalled();
});

it("再読込中に古い一時保存が返っても端末・画面に反映せず公開しない", async () => {
  const t = setup(true, true);
  let finish!: (token: string) => void;
  t.persistMasterDraft.mockReturnValueOnce(new Promise<string>(resolve => { finish = resolve; }));
  const waiting = saveWorkspacePartsDraft(t.options);
  t.invalidate();
  finish("fixture-draft-token");
  await waiting;
  expect(t.persistMasterDraft).toHaveBeenCalledOnce();
  expect(savePartsDraft).not.toHaveBeenCalled();
  expect(t.setPartsData).not.toHaveBeenCalled();
  expect(t.setPartsDirty).not.toHaveBeenCalled();
  expect(t.publishMasterDraft).not.toHaveBeenCalled();
});
