import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deferred } from "@shared/test/fixtures/deferred";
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
    vi.useRealTimers();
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

  it.each([
    ["公開版", loadPublishedPartsData, "ヘッダー"],
    ["公開版", loadPublishedPartsData, "本文"],
    ["初回下書き", () => loadPartsDraft(true), "ヘッダー"],
    ["初回下書き", () => loadPartsDraft(true), "本文"],
  ] as const)("%sの読取は30秒で終了し、遅れて届いた%sで再取得結果を上書きしない", async (_, load, phase) => {
    vi.useFakeTimers();
    const header = deferred<Response>();
    const body = deferred<unknown>();
    const fetchMock = vi.fn<typeof fetch>().mockReturnValueOnce(header.promise).mockResolvedValueOnce(Response.json(published));
    vi.stubGlobal("fetch", fetchMock);
    const pending = load();
    const signal = fetchMock.mock.calls[0]?.[1]?.signal;
    const failed = expect(pending).rejects.toThrow("タイムアウト");
    await vi.advanceTimersByTimeAsync(20_000);
    if (phase === "本文") {
      const response = Response.json({});
      vi.spyOn(response, "json").mockReturnValue(body.promise);
      header.resolve(response);
    }
    await vi.advanceTimersByTimeAsync(9_999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await failed;
    expect(signal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(localStorage.getItem("rate-sen-parts-draft-v1")).toBeNull();
    expect(localStorage.getItem("rate-sen-parts-dirty-v1")).toBeNull();

    const fresh = await load();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const saved = localStorage.getItem("rate-sen-parts-draft-v1");
    const dirty = localStorage.getItem("rate-sen-parts-dirty-v1");
    expect(fresh.categories[0]["next-part-number"]).toBe(6);
    // 中断を無視する通信でも、遅い初期化用404や旧本文を保存してはいけません。
    if (phase === "ヘッダー") header.resolve(new Response(null, { status: 404 }));
    else body.resolve({ ...published, "updated-at": "old" });
    await vi.advanceTimersByTimeAsync(0);
    expect(localStorage.getItem("rate-sen-parts-draft-v1")).toBe(saved);
    expect(localStorage.getItem("rate-sen-parts-dirty-v1")).toBe(dirty);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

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
