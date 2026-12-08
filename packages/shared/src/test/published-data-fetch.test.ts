import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchPublishedDataResponse } from "../published-data-fetch";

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
