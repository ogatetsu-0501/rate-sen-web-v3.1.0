import { describe, expect, it } from "vitest";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import {
  assertWorkspaceRevision,
  readWorkspaceSnapshot,
  WorkspaceDraftConflictError,
} from "../workspaceStore";

/** 旧来のIndexedDB下書きと新しい改訂番号付き形式の互換性を検証します。 */
const draft: WorkspaceData = {
  players: [],
  tournaments: [],
  notices: [],
  "rating-state": null,
};

describe("IndexedDB下書きの競合防止", () => {
  it("保存済み下書きがない場合は空の改訂番号で開始する", () => {
    const snapshot = readWorkspaceSnapshot(undefined);
    expect(snapshot.data).toBeNull();
    expect(snapshot.revision).toBe("");
    expect(() => assertWorkspaceRevision("", undefined)).not.toThrow();
  });

  it("旧形式は改訂番号なしで復元でき、初回保存へ移行できる", () => {
    const snapshot = readWorkspaceSnapshot(draft);
    expect(snapshot.data).toEqual(draft);
    expect(snapshot.revision).toBe("");
    expect(() => assertWorkspaceRevision("", draft)).not.toThrow();
  });

  it("新しい改訂番号で読み込んだタブの保存だけを許可する", () => {
    const stored = { data: draft, revision: "revision-2" };
    expect(readWorkspaceSnapshot(stored).revision).toBe("revision-2");
    expect(() => assertWorkspaceRevision("revision-2", stored)).not.toThrow();
  });

  it("別タブが先に保存した場合は古い改訂番号での上書きを拒否する", () => {
    const stored = { data: draft, revision: "revision-2" };
    expect(() => assertWorkspaceRevision("revision-1", stored))
      .toThrow(WorkspaceDraftConflictError);
    expect(() => assertWorkspaceRevision("", stored))
      .toThrow(WorkspaceDraftConflictError);
  });

  it("改訂番号の壊れたデータは正常な下書きとして扱わない", () => {
    expect(() => readWorkspaceSnapshot({ data: draft, revision: "" }))
      .toThrow("改訂番号が不正");
    expect(() => readWorkspaceSnapshot({ players: "broken" } as unknown as WorkspaceData))
      .toThrow("下書きが破損");
  });

  it("以前からあるお知らせ未設定の下書きを復元できる", () => {
    const snapshot = readWorkspaceSnapshot({
      players: [],
      tournaments: [],
      "rating-state": null,
    });
    expect(snapshot.data?.notices).toEqual([]);
  });
});
