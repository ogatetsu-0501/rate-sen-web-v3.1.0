import { afterEach, describe, expect, it, vi } from "vitest";
import { loadStaticEditableTournaments, loadStaticPlayers, loadStaticRatingHistory } from "../staticPublicationClient";

const base = "https://static.example.com";
const token = "test-token";
const access = { uid: "tester", role: "admin" } as const;
const read = (revision: number) => [
  loadStaticPlayers(base, token, revision, access),
  loadStaticRatingHistory(base, token, revision),
  loadStaticEditableTournaments(base, token, revision, []),
];

describe("確定版を読む公開番号", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1])("正の安全な整数でない公開番号 %s は3経路とも送信しない", async revision => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({}));
    vi.stubGlobal("fetch", fetcher);
    const checks = read(revision).map(promise => expect(promise).rejects.toThrow("公開番号が不正です。"));
    await Promise.allSettled(checks).then(results => {
      expect(results.map(result => result.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("公開番号1なら3経路の確定データだけを読む", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 1, players: [] }))
      .mockResolvedValueOnce(Response.json({ revision: 1, history: { version: 1, checkpoints: [], resets: [] } }))
      .mockResolvedValueOnce(Response.json({ revision: 1, "tournament-ids": [] }));
    vi.stubGlobal("fetch", fetcher);
    await expect(Promise.all(read(1))).resolves.toEqual([[], { version: 1, checkpoints: [], resets: [] }, []]);
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      base + "/api/preview/static/players?revision=1",
      base + "/api/preview/static/rating-history?revision=1",
      base + "/api/preview/static/editable-tournaments?revision=1",
    ]);
  });
});
