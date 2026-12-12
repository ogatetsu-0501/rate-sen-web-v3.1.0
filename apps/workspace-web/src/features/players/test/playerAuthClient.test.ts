import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { User } from "firebase/auth";
import { requestPlayerAuth } from "../playerAuthClient";
import type { PlayerAuthChange, PlayerAuthSettingsContext, PlayerAuthState } from "../types";

const context: PlayerAuthSettingsContext = {
  baseUrl: "https://static.example.com", revision: 7,
  user: { getIdToken: async () => "token" } as User,
};
const auth = { "login-id": "shared", "firebase-uid": "uid", "is-login-enabled": true };
const change: PlayerAuthChange = {
  "player-id": "0001", "login-id": "shared", "is-login-enabled": false, "expected-auth": auth,
};
const url = context.baseUrl + "/api/preview/static/players/0001/auth?revision=7";

describe("認証専用クライアント", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("現在の認証設定を読み、確定リクエストだけを送る", async () => {
    const updated = { ...auth, "is-login-enabled": false };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth }))
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth: updated, changed: true }));
    vi.stubGlobal("fetch", fetcher);
    const current = await requestPlayerAuth(context, "0001");
    const confirmed = await requestPlayerAuth(context, "0001", change);
    expectTypeOf(current.auth).toEqualTypeOf<PlayerAuthState | null>();
    expectTypeOf(current).not.toHaveProperty("changed");
    expectTypeOf(confirmed.auth).toEqualTypeOf<PlayerAuthState>();
    expectTypeOf(confirmed.changed).toEqualTypeOf<boolean>();
    expect(current).toMatchObject({ auth });
    expect(confirmed).toMatchObject({ auth: updated, changed: true });
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([url, url]);
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: "GET", cache: "no-store", redirect: "error",
      headers: { authorization: "Bearer token" } });
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual(change);
  });

  it("別選手・別公開版・不正な認証属性・変更内容不一致を拒否する", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0002", auth }))
      .mockResolvedValueOnce(Response.json({ revision: 8, "player-id": "0001", auth }))
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth: { ...auth, extra: "x" } }))
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth, changed: true }));
    vi.stubGlobal("fetch", fetcher);
    for (let i = 0; i < 3; i++) await expect(requestPlayerAuth(context, "0001")).rejects.toThrow("一致しません");
    await expect(requestPlayerAuth(context, "0001", change)).rejects.toThrow("一致しません");
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("未登録の読取と変更なしの確定を区別する", async () => {
    const confirmed = { ...auth, "is-login-enabled": false };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth: null }))
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth: confirmed, changed: false }))
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth: null, changed: false }));
    vi.stubGlobal("fetch", fetcher);
    await expect(requestPlayerAuth(context, "0001")).resolves.toStrictEqual({ revision: 7, "player-id": "0001", auth: null });
    await expect(requestPlayerAuth(context, "0001", change)).resolves.toStrictEqual({
      revision: 7, "player-id": "0001", auth: confirmed, changed: false,
    });
    await expect(requestPlayerAuth(context, "0001", change)).rejects.toThrow("一致しません");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("競合時は再送せず、未確定の変更を成功扱いしない", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: "再読み込みしてください。" }, { status: 409 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(requestPlayerAuth(context, "0001", change)).rejects.toThrow("再読み込み");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
