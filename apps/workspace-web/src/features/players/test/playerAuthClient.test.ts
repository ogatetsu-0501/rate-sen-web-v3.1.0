import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { User } from "firebase/auth";
import type { PlayerAuthReadResponse, PlayerAuthWriteResponse } from "@shared/types/static-admin-api";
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
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth: null } satisfies PlayerAuthReadResponse))
      .mockResolvedValueOnce(Response.json({ revision: 7, "player-id": "0001", auth: confirmed, changed: false } satisfies PlayerAuthWriteResponse))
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

describe("認証設定の表示用GETの期限", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(["通信", "成功本文", "エラー本文"])("%sが止まっても30秒で中止し自動再送しない", async stage => {
    vi.useFakeTimers();
    const response = new Response(null, { status: stage === "エラー本文" ? 409 : 200 });
    const json = vi.spyOn(response, "json").mockImplementation(() => new Promise<never>(() => {}));
    const fetcher = vi.fn<typeof fetch>(() => stage === "通信"
      ? new Promise<Response>(() => {})
      : new Promise(resolve => setTimeout(() => resolve(response), 20_000)));
    vi.stubGlobal("fetch", fetcher);
    const pending = expect(requestPlayerAuth(context, "0001")).rejects.toThrow("認証設定の読み込みがタイムアウト");
    await vi.advanceTimersByTimeAsync(29_999);
    const signal = fetcher.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    expect(json).toHaveBeenCalledTimes(stage === "通信" ? 0 : 1);
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(signal?.aborted).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("トークン取得中や変更POSTに表示用の期限を設定しない", async () => {
    vi.useFakeTimers();
    const delayed = { ...context, user: { getIdToken: () => new Promise<string>(resolve => setTimeout(() => resolve("token"), 31_000)) } as User };
    const updated = { ...auth, "is-login-enabled": false };
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: "合成エラー" }, { status: 409 }))
      .mockImplementationOnce(() => new Promise<Response>(resolve => setTimeout(() => resolve(
        Response.json({ revision: 7, "player-id": "0001", auth: updated, changed: true }),
      ), 31_000)));
    vi.stubGlobal("fetch", fetcher);
    const read = expect(requestPlayerAuth(delayed, "0001")).rejects.toThrow("合成エラー");
    await vi.advanceTimersByTimeAsync(31_000);
    await read;
    expect(vi.getTimerCount()).toBe(0);
    const write = requestPlayerAuth(context, "0001", change);
    await vi.advanceTimersByTimeAsync(31_000);
    await expect(write).resolves.toMatchObject({ changed: true });
    expect(fetcher.mock.calls[1]?.[1]).not.toHaveProperty("signal");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
