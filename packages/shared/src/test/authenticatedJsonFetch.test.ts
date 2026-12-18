import { afterEach, expect, it, vi } from "vitest";
import { fetchAuthenticatedJson } from "../authenticatedJsonFetch";

const url = "https://fixture.invalid/resource";
afterEach(() => vi.unstubAllGlobals());

it("認証付きGETは本文を持たず、受け取った中断シグナルをそのまま使う", async () => {
  const reply = Response.json({ fixture: true });
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(reply);
  vi.stubGlobal("fetch", fetcher);
  const { signal } = new AbortController();
  await expect(fetchAuthenticatedJson(url, "fixture-token", { signal })).resolves.toBe(reply);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(url, {
    headers: { authorization: "Bearer fixture-token" },
    cache: "no-store", redirect: "error", signal,
  });
});

it("POSTは呼出元のJSONを一度だけ送信し、失敗応答の判定は呼出元に残す", async () => {
  const reply = Response.json({ error: "合成の競合" }, { status: 409 });
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(reply);
  vi.stubGlobal("fetch", fetcher);
  await expect(fetchAuthenticatedJson(url, "fixture-token", { method: "POST", body: { revision: 2 } })).resolves.toBe(reply);
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(url, {
    method: "POST", headers: { authorization: "Bearer fixture-token", "content-type": "application/json" },
    body: '{"revision":2}', cache: "no-store", redirect: "error",
  });
});
