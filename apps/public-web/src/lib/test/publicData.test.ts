import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isPublicDataCacheFresh,
  readPublicDataCache,
} from "@public/lib/publicData";

const CACHE_KEY = "rate-sen-static-public-data-v6";

function setCache(cachedAt: number): void {
  localStorage.setItem(CACHE_KEY, JSON.stringify({
    "cached-at": cachedAt,
    data: {
      players: { version: 1, "generated-at": "2026-08-17T00:00:00Z", players: [] },
      ranking: [],
      "rating-state": {
        version: 1,
        "last-tournament-id": "",
        "updated-at": "2026-08-17T00:00:00Z",
        players: {},
      },
      parts: { version: 1, "updated-at": "2026-08-17T00:00:00Z", categories: [], parts: [] },
      tournaments: { version: 1, "generated-at": "2026-08-17T00:00:00Z", tournaments: [] },
      notices: { version: 1, "generated-at": "2026-08-17T00:00:00Z", notices: [] },
    },
  }));
}

describe("publicData cache", () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("rating-stateを正本とする静的公開データを端末キャッシュから復元する", () => {
    setCache(1_000);
    const cache = readPublicDataCache();
    expect(cache).not.toBeNull();
    expect(cache?.data.ranking).toEqual([]);
    expect(cache?.data["rating-state"].players).toEqual({});
    expect(cache?.data.tournaments.tournaments).toEqual([]);
    expect(cache?.data.statistics.tournaments).toEqual([]);
  });

  it("10分以内だけ新しいキャッシュとして扱う", () => {
    vi.spyOn(Date, "now").mockReturnValue(600_000);
    setCache(1_000);
    const cache = readPublicDataCache();
    expect(cache).not.toBeNull();
    expect(cache ? isPublicDataCacheFresh(cache) : false).toBe(true);

    vi.spyOn(Date, "now").mockReturnValue(602_000);
    expect(cache ? isPublicDataCacheFresh(cache) : true).toBe(false);
  });
});
