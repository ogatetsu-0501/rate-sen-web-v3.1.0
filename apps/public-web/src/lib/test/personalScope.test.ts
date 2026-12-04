import { afterEach, describe, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import type { PublicTournamentIndexEntry } from "@shared/types";
import { loadPersonalScope, loadStaticPersonalScope } from "../personalScope";

const base = "https://static.example.com";
const user = { uid: "user", getIdToken: async () => "token" } as User;
const tournaments: PublicTournamentIndexEntry[] = [
  { "tournament-id": "own", "tournament-name": "担当", "held-on": "2026-11-01", month: "2026-11", "participant-ids": ["0001"], "top-four": [] },
  { "tournament-id": "other", "tournament-name": "別大会", "held-on": "2026-11-02", month: "2026-11", "participant-ids": ["0002"], "top-four": [] },
];
const player = { "management-id": "0001", "player-name": "新しい名前" };
const result = { revision: 7, role: "admin", players: [player], "tournament-ids": ["own"] };

describe("Static Assets個人データの取得", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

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

  it("異なる公開版、担当外選手、認証属性の混入、不明大会を拒否する", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ...result, revision: 8 }))
      .mockResolvedValueOnce(Response.json({ ...result, players: [{ ...player, "management-id": "0002" }] }))
      .mockResolvedValueOnce(Response.json({ ...result, players: [{ ...player, "login-id": "secret" }] }))
      .mockResolvedValueOnce(Response.json({ ...result, "tournament-ids": ["missing"] }));
    vi.stubGlobal("fetch", fetcher);
    for (let i = 0; i < 4; i++) await expect(loadStaticPersonalScope(base, user, tournaments, 7)).rejects.toThrow();
  });

  it("新API失敗時に旧Firestoreへフォールバックしない", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}, { status: 409 }));
    vi.stubGlobal("fetch", fetcher);
    vi.stubEnv("VITE_STATIC_PERSONAL_API_BASE_URL", base);
    await expect(loadPersonalScope(user, tournaments, 7)).rejects.toThrow("再読み込み");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
