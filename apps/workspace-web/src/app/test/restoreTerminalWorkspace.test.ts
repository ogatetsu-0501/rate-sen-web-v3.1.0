import { workspaceEmptyParts } from "@workspace/test/fixtures/workspaceParts";
import { expect, it, vi } from "vitest";
import { restoreTerminalWorkspace } from "../restoreTerminalWorkspace";
import type { loadTerminalRestoreSnapshot } from "../loadTerminalRestoreSnapshot";

type Snapshot = Awaited<ReturnType<typeof loadTerminalRestoreSnapshot>>;
const snapshot: Snapshot = {
  restoredData: { players: [], tournaments: [], notices: [], "rating-state": null, "cloudflare-preview-revision": 7 },
  publishedParts: workspaceEmptyParts("fixture"),
};

function setup() {
  let current = true;
  const options = {
    isStaticWorkspace: true, hasActiveDraft: false,
    assertCanManageGlobal: vi.fn(), confirmRestore: vi.fn(() => true),
    beginRestore: vi.fn(() => () => current),
    loadSnapshot: vi.fn(async () => snapshot), applySnapshot: vi.fn(),
    runBusy: vi.fn(async (action: () => Promise<void>, _message: string, _isCurrent: () => boolean) => { await action(); }),
  };
  return { options, invalidate: () => { current = false; } };
}

it("画面の確認で取り消せば端末復元の取得を始めない", async () => {
  const { options } = setup();
  options.confirmRestore.mockReturnValueOnce(false);
  await restoreTerminalWorkspace(options);
  expect(options.confirmRestore).toHaveBeenCalledWith(expect.stringContaining("未公開変更は失われます"));
  expect(options.beginRestore).not.toHaveBeenCalled();
  expect(options.loadSnapshot).not.toHaveBeenCalled();
  expect(options.applySnapshot).not.toHaveBeenCalled();
});

it("公開用の一時保存がある現行方式では復元を開始しない", async () => {
  const { options } = setup();
  await expect(restoreTerminalWorkspace({ ...options, hasActiveDraft: true })).rejects.toThrow("一時保存を確定または破棄してください");
  expect(options.confirmRestore).not.toHaveBeenCalled();
  expect(options.loadSnapshot).not.toHaveBeenCalled();
});

it("合成の復元結果は現在の操作の場合だけ端末への反映へ渡す", async () => {
  const t = setup();
  let finish!: (snapshot: Snapshot) => void;
  t.options.loadSnapshot.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const pending = restoreTerminalWorkspace(t.options);
  t.invalidate();
  finish(snapshot);
  await pending;
  expect(t.options.applySnapshot).not.toHaveBeenCalled();

  const ready = setup();
  await restoreTerminalWorkspace(ready.options);
  expect(ready.options.applySnapshot).toHaveBeenCalledExactlyOnceWith(snapshot);
});
