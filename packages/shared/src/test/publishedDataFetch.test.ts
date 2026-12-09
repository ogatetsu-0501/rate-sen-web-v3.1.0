import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchPublishedDataResponse, fetchRequiredPublishedJson } from "../publishedDataFetch";

afterEach(() => vi.unstubAllGlobals());

describe("公開JSONの読取り", () => {
  it("設定先の末尾のスラッシュを正規化し、ブラウザキャッシュを使わない", async () => {
    const response = Response.json({ fixture: true });
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchPublishedDataResponse("https://fixture.invalid/", "/data/players.json")).resolves.toBe(response);
    expect(fetchMock).toHaveBeenCalledWith("https://fixture.invalid/data/players.json", { cache: "no-store" });
  });

  it("接続先未指定なら同じオリジンを使い、404は呼び出し元へ渡す", async () => {
    const response = new Response(null, { status: 404 });
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchPublishedDataResponse(undefined, "/data/parts.json")).resolves.toBe(response);
    expect(fetchMock).toHaveBeenCalledWith("/data/parts.json", { cache: "no-store" });
  });
});

describe("必須の公開JSON", () => {
  it("200はキャッシュなしで取得し、JSONの値をそのまま返す", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ version: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchRequiredPublishedJson(undefined, "/data/players.json", "公開データ"))
      .resolves.toEqual({ version: 1 });
    expect(fetchMock).toHaveBeenCalledWith("/data/players.json", { cache: "no-store" });
  });

  it.each([[404, "公開データ"], [503, "公開済みデータ"]] as const)(
    "%sでは本文を読まず、呼び出し側の文言を保つ",
    async (status, label) => {
      const response = new Response("fixture error", { status });
      const json = vi.spyOn(response, "json");
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
      await expect(fetchRequiredPublishedJson(undefined, "/data/players.json", label))
        .rejects.toThrow(`${label}を取得できませんでした (${status})。`);
      expect(json).not.toHaveBeenCalled();
    },
  );

  it("200でもJSONが壊れていれば読み取りを拒否する", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("not JSON")));
    await expect(fetchRequiredPublishedJson(undefined, "/data/players.json", "公開データ"))
      .rejects.toBeInstanceOf(SyntaxError);
  });
});
