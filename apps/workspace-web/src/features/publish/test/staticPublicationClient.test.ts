import { afterEach, describe, expect, it, vi } from "vitest";
import { loadStaticPublicationStatus, loadStaticTournamentCalculation, commitStaticTournament, publishStaticMaster,
  reconcileStaticPublication, releaseStaticReservation, loadStaticPlayers } from "@workspace/features/publish/staticPublicationClient";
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
