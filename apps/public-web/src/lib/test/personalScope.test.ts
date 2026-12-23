import { afterEach, describe, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import type { PublicTournamentIndexEntry } from "@shared/types";
import type { PersonalScopePlayer, StaticPersonalScopeResponse } from "../personalScopeTypes";
import { loadPersonalScope, loadStaticPersonalScope } from "../personalScope";

const base = "https://static.example.com";
const user = { uid: "user", getIdToken: async () => "token" } as User;
const tournaments: PublicTournamentIndexEntry[] = [
  { "tournament-id": "own", "tournament-name": "担当", "held-on": "2026-11-01", month: "2026-11", "participant-ids": ["0001"], "top-four": [] },
  { "tournament-id": "other", "tournament-name": "別大会", "held-on": "2026-11-02", month: "2026-11", "participant-ids": ["0002"], "top-four": [] },
];
const player = { "management-id": "0001", "player-name": "新しい名前" } satisfies PersonalScopePlayer;
const result = { revision: 7, role: "admin", players: [player], "tournament-ids": ["own"] } satisfies StaticPersonalScopeResponse;

describe("Static Assets個人データの取得", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("Workerの担当大会判定を利用し、公開一覧にUIDがなくても復元できる", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(result));
    vi.stubGlobal("fetch", fetcher);
    vi.stubEnv("VITE_STATIC_PERSONAL_API_BASE_URL", base);
    await expect(loadPersonalScope(user, tournaments, 7)).resolves.toEqual({
      role: "admin", visiblePlayers: [player], managedTournaments: [tournaments[0]],
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe(base + "/api/preview/static/personal-scope?revision=7");
    expect(fetcher.mock.calls[0]?.[1]?.headers).toEqual({ authorization: "Bearer token" });
  });

  describe("管理者本人と担当選手の全履歴", () => {
    const self = { "management-id": "0003", "player-name": "本人" };
    const outsider = { "management-id": "0002", "player-name": "対象外" };
    const history = { ...tournaments[1], "tournament-id": "history", "participant-ids": ["0001", "0002"] };
    const catalog = [...tournaments, history];
    const response = { ...result, players: [self, player], "own-player-ids": ["0003"],
      "managed-tournament-ids": ["own"], "tournament-ids": ["own", "history"] };

    it("担当大会がなくても本人を選択できる", async () => {
      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json({
        ...response, players: [self], "managed-tournament-ids": [], "tournament-ids": [],
      })));
      await expect(loadStaticPersonalScope(base, user, catalog, 7)).resolves.toEqual({
        role: "admin", visiblePlayers: [self], managedTournaments: [],
      });
    });

    it("担当選手の過去大会を含めるが過去対戦相手に閲覧権限を波及させない", async () => {
      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json(response)));
      await expect(loadStaticPersonalScope(base, user, catalog, 7)).resolves.toEqual({
        role: "admin", visiblePlayers: [self, player], managedTournaments: [catalog[0], history],
      });
    });

    it.each([
      { ...response, players: [self, player, outsider], "tournament-ids": ["own", "other", "history"] },
      { ...response, "tournament-ids": ["own"] },
      { ...response, "tournament-ids": ["own", "other", "history"] },
      { ...response, "own-player-ids": ["0004"] },
      { ...response, "own-player-ids": undefined },
      { ...response, "managed-tournament-ids": ["own", "own"] },
      { ...response, role: null },
    ])("不正な閲覧範囲を拒否する (%#)", async body => {
      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json(body)));
      await expect(loadStaticPersonalScope(base, user, catalog, 7)).rejects.toThrow();
    });
  });

  it.each(["headers", "body"] as const)("個人データの%sが止まったら同じ30秒で打ち切り、次の手動取得で復旧する", async phase => {
    vi.useFakeTimers();
    const response = Response.json(result);
    let readBodyAt: number | undefined;
    const started = Date.now();
    const fetcher = vi.fn<typeof fetch>().mockImplementationOnce((_url, options) => {
      const signal = options?.signal;
      if (!signal) return Promise.reject(new Error("読み取り期限が設定されていません。"));
      const waitForAbort = <Value,>() => new Promise<Value>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
      if (phase === "headers") return waitForAbort<Response>();
      return new Promise<Response>(resolve => {
        setTimeout(() => {
          vi.spyOn(response, "json").mockImplementation(() => {
            readBodyAt = Date.now() - started;
            return waitForAbort<unknown>();
          });
          resolve(response);
        }, 20_000);
      });
    }).mockImplementationOnce(async () => Response.json(result));
    vi.stubGlobal("fetch", fetcher);
    let settled = false;
    const pending = loadStaticPersonalScope(base, user, tournaments, 7).finally(() => { settled = true; });
    const outcome = pending.then(() => null, (error: unknown) => error);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(settled).toBe(false);
    if (phase === "body") expect(readBodyAt).toBe(20_000);
    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toMatchObject({ message: "個人データの読み込みがタイムアウトしました。再試行してください。" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetcher).toHaveBeenCalledTimes(1);

    await expect(loadStaticPersonalScope(base, user, tournaments, 7)).resolves.toEqual({
      role: "admin", visiblePlayers: [player], managedTournaments: [tournaments[0]],
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1]?.[1]?.signal?.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("認証トークンを準備する間はHTTPの期限を消費しない", async () => {
    vi.useFakeTimers();
    const delayedUser = { uid: "user", getIdToken: () => new Promise<string>(resolve => {
      setTimeout(() => resolve("late-token"), 40_000);
    }) } as User;
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(result));
    vi.stubGlobal("fetch", fetcher);
    const pending = loadStaticPersonalScope(base, delayedUser, tournaments, 7);
    await vi.advanceTimersByTimeAsync(39_999);
    expect(fetcher).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toMatchObject({ role: "admin" });
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      headers: { authorization: "Bearer late-token" }, cache: "no-store", redirect: "error",
    });
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("異なる公開版、担当外選手、認証属性の混入、不明大会を拒否する", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ...result, revision: 8 }))
      .mockResolvedValueOnce(Response.json({ ...result, players: [{ ...player, "management-id": "0002" }] }))
      .mockResolvedValueOnce(Response.json({ ...result, players: [{ ...player, "login-id": "secret" }] }))
      .mockResolvedValueOnce(Response.json({ ...result, "tournament-ids": ["missing"] }));
    vi.stubGlobal("fetch", fetcher);
    for (let i = 0; i < 4; i++) await expect(loadStaticPersonalScope(base, user, tournaments, 7)).rejects.toThrow();
  });

  it("閲覧範囲のトークン取得・通信失敗は内部の理由を出さない", async () => {
    const failed = new Error("synthetic-internal-diagnostic");
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(failed);
    vi.stubGlobal("fetch", fetcher);
    const expiredUser = { ...user, getIdToken: vi.fn().mockRejectedValue(failed) } as User;
    await expect(loadStaticPersonalScope(base, expiredUser, tournaments, 7)).rejects.toMatchObject({
      message: "個人データを読み込むためのログイン情報を確認できませんでした。",
    });
    expect(fetcher).not.toHaveBeenCalled();
    await expect(loadStaticPersonalScope(base, user, tournaments, 7)).rejects.toMatchObject({
      message: "個人データを取得できませんでした。通信状態を確認して再試行してください。",
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("新API失敗時に旧Firestoreへフォールバックしない", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}, { status: 409 }));
    vi.stubGlobal("fetch", fetcher);
    vi.stubEnv("VITE_STATIC_PERSONAL_API_BASE_URL", base);
    await expect(loadPersonalScope(user, tournaments, 7)).rejects.toThrow("再読み込み");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it.each([null, "super-admin"] as const)("全大会を見るロール %s は既存の表示順を保つ", async (role) => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      ...result, role, "tournament-ids": ["other", "own"],
    } satisfies StaticPersonalScopeResponse)));
    await expect(loadStaticPersonalScope(base, user, tournaments, 7)).resolves.toEqual({
      role, visiblePlayers: [player], managedTournaments: tournaments,
    });
  });

  it.each([null, [], { ...result, players: [null] }, { ...result, "tournament-ids": ["own", 7] }])(
    "正常なJSONでも応答の形が契約と違えば表示しない (%#)", async body => {
      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json(body)));
      await expect(loadStaticPersonalScope(base, user, tournaments, 7)).rejects.toThrow("個人データと公開大会一覧が一致しません");
    },
  );

  it("成功ステータスでも本文がJSONでなければ形式エラーにする", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response("{")));
    await expect(loadStaticPersonalScope(base, user, tournaments, 7)).rejects.toThrow("個人データの形式を確認できませんでした");
  });

  it.each([401, 403, 503])("HTTP %s は成功応答として解釈しない", async status => {
    const body = new Response("broken", { status });
    const read = vi.spyOn(body, "json");
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(body));
    await expect(loadStaticPersonalScope(base, user, tournaments, 7)).rejects.toThrow("公開情報を再読み込み");
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    { body: { ...result, players: [player, player] }, catalog: tournaments },
    { body: { ...result, "tournament-ids": ["own", "own"] }, catalog: tournaments },
    { body: result, catalog: [tournaments[0], tournaments[0]] },
  ])("応答または大会一覧のIDが重複した場合は照合エラーにする (%#)", async ({ body, catalog }) => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json(body)));
    await expect(loadStaticPersonalScope(base, user, catalog, 7)).rejects.toThrow("個人データと公開大会一覧が一致しません。");
  });

  it.each([
    { origin: base + "/preview", revision: 7 },
    { origin: base, revision: undefined },
  ])("配信元または公開版が不適切なら認証準備前に停止する (%#)", async ({ origin, revision }) => {
    const getIdToken = vi.fn(user.getIdToken);
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticPersonalScope(origin, { ...user, getIdToken }, tournaments, revision))
      .rejects.toThrow("個人データの公開基準が不正です。");
    expect(getIdToken).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
