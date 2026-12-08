import { afterEach, describe, expect, it, vi } from "vitest";
import { loadStaticPublicationStatus, loadStaticTournamentCalculation, commitStaticTournament, publishStaticMaster,
  reconcileStaticPublication, releaseStaticReservation, loadStaticPlayers, loadStaticRatingHistory } from "@workspace/features/publish/staticPublicationClient";
import type { StaticTournamentRequest, ScopedTournamentCommitInput } from "../types";

const base = "https://static.example.com";
const draftToken = "00000000-0000-4000-8000-000000000001";
const proposal = { "expected-revision": 7, "expected-tournament-revision": 0, "draft-token": draftToken,
  tournament: { "tournament-id": "new", revision: 1 }, matches: [] } as unknown as StaticTournamentRequest;
const commit = { "expected-revision": 7 } as ScopedTournamentCommitInput;
const state = { revision: 8, status: "published", "published-revision": 8, "updated-at": "", "error-code": "" };

describe("Static Assets公開クライアント", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("固定申請を計算・確定へ送信し、旧deployを呼ばない", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 7, proposalId: draftToken, tournamentId: "new",
        "asset-format": "static-v1", "statistics-input-mode": "browser-v1", "rating-prefix": [], "statistics-inputs": [], bundles: [] }))
      .mockResolvedValueOnce(Response.json(state));
    vi.stubGlobal("fetch", fetcher);
    await loadStaticTournamentCalculation(base, "token", proposal);
    await expect(commitStaticTournament(base, "token", { proposal, commit })).resolves.toEqual({
      revision: 8, status: "published", "published-revision": 8,
    });
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([base + "/api/preview/static/tournament-calculation", base + "/api/preview/static/tournament-commit"]);
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({ proposal, commit });
    expect(fetcher.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: "Bearer token" });
  });

  it("マスターの確定応答を検証し、競合時は別経路へ送らない", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ revision: 8, status: "published" }))
      .mockResolvedValueOnce(Response.json({}, { status: 409 }));
    vi.stubGlobal("fetch", fetcher);
    const input = { kind: "notice-update" as const, "expected-revision": 7, "draft-token": draftToken, "notice-id": "notice", notice: null };
    await expect(publishStaticMaster(base, "token", input)).resolves.toEqual({ revision: 8, status: "published", "published-revision": 8 });
    await expect(publishStaticMaster(base, "token", input)).rejects.toThrow("競合");
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([base + "/api/preview/static/notices", base + "/api/preview/static/notices"]);
  });

  it("結果不明は照合API、計算中断は解除APIだけを呼ぶ", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ revision: 8, status: "published" }))
      .mockResolvedValueOnce(Response.json(state)).mockResolvedValueOnce(Response.json({ status: "released" }));
    vi.stubGlobal("fetch", fetcher);
    await expect(reconcileStaticPublication(base, "token")).resolves.toEqual(state);
    await releaseStaticReservation(base, "token", draftToken);
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([base + "/api/preview/static/reconcile", base + "/api/preview/static/status", base + "/api/preview/static/release"]);
    expect(JSON.parse(String(fetcher.mock.calls[2]?.[1]?.body))).toEqual({ token: draftToken });
  });

  it("未移行時に旧R2の状態を取得しない", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}, { status: 503 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticPublicationStatus(base, "token")).rejects.toThrow("HTTP 503");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});


describe("確定選手の読み取り", () => {
  afterEach(() => vi.unstubAllGlobals());
  const date = "2026-11-26T00:00:00Z";
  const own = { "management-id": "0001", "created-by-uid": "owner", "player-name": "匿名選手",
    "is-anonymous": true, "login-id": "login", "firebase-uid": "uid", "is-active": true,
    "is-rating-participant": true, "is-login-enabled": true, "created-at": date, "updated-at": date };
  const other = { "management-id": "0002", "created-by-uid": "other", "player-name": "別選手",
    "is-anonymous": false, "is-active": false, "is-rating-participant": false, "is-login-enabled": false,
    "created-at": date, "updated-at": date };
  const access = { uid: "owner", role: "admin" } as const;

  it("担当選手だけ認証属性を取得し、他担当の属性は空欄として扱う", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ revision: 7, players: [other, own] }));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticPlayers(base, "token", 7, access)).resolves.toEqual([own, { ...other, "login-id": "", "firebase-uid": "" }]);
    expect(fetcher.mock.calls[0]?.[0]).toBe(base + "/api/preview/static/players?revision=7");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("異なる公開版・重複ID・認証属性の漏えい・担当選手の属性欠損を拒否する", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 8, players: [own] }))
      .mockResolvedValueOnce(Response.json({ revision: 7, players: [own, own] }))
      .mockResolvedValueOnce(Response.json({ revision: 7, players: [{ ...other, "login-id": "secret", "firebase-uid": "secret-uid" }] }))
      .mockResolvedValueOnce(Response.json({ revision: 7, players: [{ ...own, "login-id": undefined }] }));
    vi.stubGlobal("fetch", fetcher);
    for (let i = 0; i < 4; i++) await expect(loadStaticPlayers(base, "token", 7, access)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
});

describe("確定済みレート履歴の読み取り", () => {
  afterEach(() => vi.unstubAllGlobals());
  const rating = { rating: 1510, deviation: 200, volatility: 0.06 };
  const reset = { "reset-id": "fixture-reset", "held-on": "2026-11-26", "created-at": "2026-11-25T15:00:00Z" };
  const checkpoint = { "event-key": '["reset","fixture-reset","2026-11-26","2026-11-25T15:00:00Z"]',
    players: { "0001": rating, "0002": { ...rating, "last-participated-on": "2026-11-20" } } };
  const history = { version: 1, checkpoints: [checkpoint], resets: [reset] };

  it("最終参加日未設定の状態も含めて、確定済みの履歴をそのまま返す", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ revision: 7, history }));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticRatingHistory(base, "token", 7)).resolves.toEqual(history);
    expect(fetcher.mock.calls[0]?.[0]).toBe(base + "/api/preview/static/rating-history?revision=7");
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("GET");
  });

  it.each([
    ["異なる公開版", { revision: 8, history }],
    ["異なる履歴バージョン", { revision: 7, history: { ...history, version: 2 } }],
    ["選手状態の欠損", { revision: 7, history: { ...history, checkpoints: [{ "event-key": "fixture" }] } }],
    ["数値型でない選手レート", { revision: 7, history: { ...history, checkpoints: [
      { ...checkpoint, players: { "0001": { ...rating, rating: "1510" } } },
    ] } }],
    ["開催日の欠損", { revision: 7, history: { ...history, resets: [{ ...reset, "held-on": undefined }] } }],
  ])("%sを計算へ渡さず拒否する", async (_label, body) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body));
    vi.stubGlobal("fetch", fetcher);
    await expect(loadStaticRatingHistory(base, "token", 7)).rejects.toThrow("確定レート履歴が一致しません。");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
