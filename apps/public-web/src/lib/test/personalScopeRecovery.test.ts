import { afterEach, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import { loadPersonalScopeWithRecovery } from "../personalScopeRecovery";

const user = { getIdToken: async () => "synthetic-token" } as User;
const fresh = (revision: number) => ({ version: 2, "publish-revision": revision, "generated-at": "", tournaments: [] });
const publishedTournament = { "tournament-id": "fresh", "tournament-name": "新しい公開大会",
  "held-on": "2026-12-16", month: "2026-12", "participant-ids": ["one"], "top-four": [] };
const oldTournament = { ...publishedTournament, "tournament-id": "old", "tournament-name": "旧版専用大会" };
const matched = { revision: 8, role: null, players: [{ "management-id": "one", "player-name": "合成" }], "tournament-ids": [] };

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function fixture() {
  vi.useFakeTimers();
  vi.stubEnv("VITE_STATIC_PERSONAL_API_BASE_URL", "https://fixture.invalid");
  const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

it("409から一覧と閲覧範囲を同じ新版で再取得し、反映中を通知", async () => {
  const fetcher = fixture()
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ ...fresh(8), tournaments: [publishedTournament] }))
    .mockResolvedValueOnce(Response.json({ ...matched, "tournament-ids": ["fresh"] }));
  const show = vi.fn();
  const result = loadPersonalScopeWithRecovery(user, [oldTournament], 7, new AbortController().signal, show);
  await vi.advanceTimersByTimeAsync(500);
  expect(await result).toMatchObject({ visiblePlayers: matched.players, managedTournaments: [publishedTournament] });
  expect(show).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    "https://fixture.invalid/api/preview/static/personal-scope?revision=7",
    "/data/tournaments/index.json",
    "https://fixture.invalid/api/preview/static/personal-scope?revision=8",
  ]);
  expect(fetcher.mock.calls.every(([, request]) => request.cache === "no-store" && !request.body)).toBe(true);
});

it("ログアウト等で待機中に中断したら新しい取得や認証要求をしない", async () => {
  const fetcher = fixture().mockResolvedValueOnce(new Response(null, { status: 409 }));
  const show = vi.fn();
  const controller = new AbortController();
  const result = loadPersonalScopeWithRecovery(user, [], 7, controller.signal, show);
  const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
  await vi.advanceTimersByTimeAsync(0);
  controller.abort();
  await rejected;
  await vi.advanceTimersByTimeAsync(12000);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("権限エラーは隠さず再試行しない", async () => {
  const fetcher = fixture().mockResolvedValueOnce(new Response(null, { status: 401 }));
  const show = vi.fn();
  await expect(loadPersonalScopeWithRecovery(user, [], 7, new AbortController().signal, show))
    .rejects.toThrow("確定済み個人データを取得できません");
  expect(show).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("公開中の409が続いても4回で終了して手動再読込みを案内", async () => {
  const fetcher = fixture().mockImplementation(async url => url.includes("/index.json")
    ? Response.json(fresh(8)) : new Response(null, { status: 409 }));
  const show = vi.fn();
  const outcome = expect(loadPersonalScopeWithRecovery(user, [], 7, new AbortController().signal, show))
    .rejects.toThrow("少し時間をおいて再読み込み");
  await vi.advanceTimersByTimeAsync(12_000);
  await outcome;
  expect(fetcher).toHaveBeenCalledTimes(9);
});

it("異なる版でも応答形式が不正ならエラーを隠さない", async () => {
  const fetcher = fixture().mockResolvedValueOnce(Response.json({ ...matched, players: null }));
  const show = vi.fn();
  await expect(loadPersonalScopeWithRecovery(user, [], 7, new AbortController().signal, show))
    .rejects.toThrow("個人データと公開大会一覧が一致しません。");
  expect(show).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
