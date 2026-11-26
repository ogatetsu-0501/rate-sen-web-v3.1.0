import { afterEach, describe, expect, it, vi } from "vitest";
import { loadStaticPublicationStatus, loadStaticTournamentCalculation, commitStaticTournament, publishStaticMaster,
  reconcileStaticPublication, releaseStaticReservation } from "@workspace/lib/staticPublicationClient";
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
