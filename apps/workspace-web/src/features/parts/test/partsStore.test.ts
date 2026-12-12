import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPartsDraft, loadPublishedPartsData } from "../partsStore";

/** 端末のローカル保存とHTTP応答を分離して初期化判定を検証します。 */
function response(status: number, value: unknown = {}) {
  const json = vi.fn(async () => value);
  const fetchMock = vi.fn(async () => ({ ok: status === 200, status, json }));
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, json };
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
    const { fetchMock, json } = response(404);
    const parts = await loadPartsDraft(true);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(json).not.toHaveBeenCalled();
    expect(parts.parts.length).toBeGreaterThan(0);
    expect(localStorage.getItem("rate-sen-parts-dirty-v1")).toBe("true");
  });

  it("通信障害を初期データとして扱わず、端末内の状態を書き換えない", async () => {
    const { fetchMock, json } = response(503);
    await expect(loadPartsDraft(true)).rejects.toThrow("パーツマスターを読み込めませんでした (503)。再読み込みしてください。");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(json).not.toHaveBeenCalled();
    expect(localStorage.getItem("rate-sen-parts-draft-v1")).toBeNull();
    expect(localStorage.getItem("rate-sen-parts-dirty-v1")).toBeNull();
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
  const published = {
    version: 1, "updated-at": "2026-12-01",
    categories: [{ "type-id": "blade", name: "ブレード", "sort-order": 1, enabled: true }],
    parts: [{ "part-id": "blade-5", "type-id": "blade", "part-name-id": "5", name: "合成パーツ", enabled: true }],
  };

  it("旧公開パーツの未設定の採番を補い、公開読込自体は端末へ書き込まない", async () => {
    const { fetchMock, json } = response(200, published);
    const readonly = await loadPublishedPartsData();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(json).toHaveBeenCalledOnce();
    expect(readonly.categories[0]["next-part-number"]).toBe(6);
    expect(localStorage.getItem("rate-sen-parts-draft-v1")).toBeNull();
    const initialDraft = await loadPartsDraft();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(json).toHaveBeenCalledTimes(2);
    expect(initialDraft).toEqual(readonly);
    expect(localStorage.getItem("rate-sen-parts-dirty-v1")).toBe("false");
  });

  it.each([
    { ...published, categories: [{ ...published.categories[0], "next-part-number": "6" }] },
    { ...published, parts: [{ ...published.parts[0], name: 5 }] },
    { ...published, parts: [{ ...published.parts[0], enabled: "yes" }] },
  ])("公開JSONの不正な行を読み込まず、新しい端末下書きを作らない (%#)", async badDocument => {
    response(200, badDocument);
    await expect(loadPublishedPartsData()).rejects.toThrow("形式が不正");
    await expect(loadPartsDraft(true)).rejects.toThrow("形式が不正");
    expect(localStorage.getItem("rate-sen-parts-draft-v1")).toBeNull();
    expect(localStorage.getItem("rate-sen-parts-dirty-v1")).toBeNull();
  });

  it("壊れた公開パーツを取得しても、未公開の端末下書きとフラグは保持する", async () => {
    const draft = JSON.stringify(published);
    localStorage.setItem("rate-sen-parts-draft-v1", draft);
    localStorage.setItem("rate-sen-parts-dirty-v1", "true");
    response(200, { ...published, parts: [null] });
    await expect(loadPublishedPartsData()).rejects.toThrow("形式が不正");
    expect(localStorage.getItem("rate-sen-parts-draft-v1")).toBe(draft);
    expect(localStorage.getItem("rate-sen-parts-dirty-v1")).toBe("true");
  });
});
