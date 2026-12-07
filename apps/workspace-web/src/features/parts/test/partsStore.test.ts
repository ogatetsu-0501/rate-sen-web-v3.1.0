import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPartsDraft } from "../partsStore";

/** 端末のローカル保存とHTTP応答を分離して初期化判定を検証します。 */
function response(status: number, value: unknown = {}): void {
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: status === 200,
    status,
    json: async () => value,
  })));
}

describe("loadPartsDraft", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("公開パーツ404でも初回起動と確定していなければ初期化しない", async () => {
    response(404);
    await expect(loadPartsDraft()).rejects.toThrow("404");
    expect(localStorage.getItem("rate-sen-parts-draft-v1")).toBeNull();
  });

  it("初回起動と確定したときだけ404から初期データを生成する", async () => {
    response(404);
    const parts = await loadPartsDraft(true);
    expect(parts.parts.length).toBeGreaterThan(0);
    expect(localStorage.getItem("rate-sen-parts-dirty-v1")).toBe("true");
  });

  it("通信障害を初期データとして扱わず、端末内の状態を書き換えない", async () => {
    response(503);
    await expect(loadPartsDraft(true)).rejects.toThrow("503");
    expect(localStorage.getItem("rate-sen-parts-draft-v1")).toBeNull();
  });

  it("破損したローカルJSONを削除せず、画面をブロックできるエラーにする", async () => {
    localStorage.setItem("rate-sen-parts-draft-v1", "{invalid");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadPartsDraft(true)).rejects.toThrow("破損");
    expect(localStorage.getItem("rate-sen-parts-draft-v1")).toBe("{invalid");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("公開パーツが不正形式なら初期値へ置き換えない", async () => {
    response(200, { parts: [], categories: "invalid" });
    await expect(loadPartsDraft(true)).rejects.toThrow("形式が不正");
    expect(localStorage.getItem("rate-sen-parts-draft-v1")).toBeNull();
  });
});
