import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isPublicDataCacheFresh,
  loadTournamentDetail,
  loadTournamentAssetV2,
  loadMonthlyTournamentData,
  readPublicDataCache,
  refreshPublicData,
  retryPublicStatistics,
} from "@public/lib/publicData";
import { makePublicDocumentFixtures } from "./fixtures/publicDocuments";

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
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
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

  it("最終参加日のない旧公開レートと明示した空欄を端末キャッシュで保持する", () => {
    setCache(1_000);
    const stored = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
    const rating = { rating: 1500, deviation: 350, volatility: 0.06 };
    const ratings = { legacy: rating, reset: { ...rating, "last-participated-on": "" } };
    stored.data["rating-state"].players = ratings;
    localStorage.setItem(CACHE_KEY, JSON.stringify(stored));

    const cache = readPublicDataCache();
    expect(cache?.data["rating-state"].players).toStrictEqual(ratings);
    expect(cache?.["cached-at"]).toBe(1_000);
  });

  it.each([0, -1, "0", null, false, undefined])(
    "保存時刻 %j は有限の0以上の数値だけを受け付ける",
    (cachedAt) => {
      setCache(1000);
      const stored = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
      stored["cached-at"] = cachedAt;
      localStorage.setItem(CACHE_KEY, JSON.stringify(stored));

      if (cachedAt === 0) expect(readPublicDataCache()?.["cached-at"]).toBe(0);
      else expect(readPublicDataCache()).toBeNull();
    },
  );

  it("JSONを読めても保存時刻が有限値でなければ使用しない", () => {
    setCache(0);
    const stored = localStorage.getItem(CACHE_KEY)?.replace('"cached-at":0', '"cached-at":1e400') ?? "";
    localStorage.setItem(CACHE_KEY, stored);
    expect(readPublicDataCache()).toBeNull();
  });

  it("不完全な保存データや配列になっていない大会一覧を使用しない", () => {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ "cached-at": 1000, data: true }));
    expect(readPublicDataCache()).toBeNull();
    setCache(1000);
    const stored = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
    stored.data.tournaments.tournaments = {};
    localStorage.setItem(CACHE_KEY, JSON.stringify(stored));
    expect(readPublicDataCache()).toBeNull();
  });

  it.each([
    ["ranking", [{ "player-id": "0001", rating: "broken", "rating-change": 0 }]],
    ["players", { version: 1, "generated-at": "", players: [null] }],
    ["tournaments", { version: 1, "generated-at": "", tournaments: [{}] }],
    ["notices", { version: 1, "generated-at": "", notices: [{ "notice-id": "1" }] }],
  ])("必須データ %s の中に壊れた行があればキャッシュを使わない", (field, invalid) => {
    setCache(1000);
    const stored = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
    stored.data[field] = invalid;
    localStorage.setItem(CACHE_KEY, JSON.stringify(stored));
    expect(readPublicDataCache()).toBeNull();
  });

  it("統計を持たない旧キャッシュを保ち、壊れた統計を含むものは使用しない", () => {
    setCache(1000);
    expect(readPublicDataCache()?.data.statistics.tournaments).toEqual([]);
    const stored = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
    stored.data.statistics = { tournaments: "invalid", months: [] };
    localStorage.setItem(CACHE_KEY, JSON.stringify(stored));
    expect(readPublicDataCache()).toBeNull();
  });

  it("端末に保存した統計の入れ子も通信時と同じ形で検証する", () => {
    setCache(1000);
    const stored = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
    const cumulative = {
      "scope-type": "cumulative", "scope-key": "all", label: "累計",
      "participant-entry-count": 0, "registered-entry-count": 0, "registered-bey-count": 0,
      "coverage-rate": 0, "match-count": 0, parts: [], customs: [],
    };
    stored.data.statistics = {
      version: 1, "generated-at": "", settings: { tournament: 5, month: 5, cumulative: 5 },
      tournaments: [], months: [], cumulative,
    };
    localStorage.setItem(CACHE_KEY, JSON.stringify(stored));
    expect(readPublicDataCache()?.data.statistics.cumulative).toEqual(cumulative);

    stored.data.statistics.cumulative = { ...cumulative, "coverage-rate": "broken" };
    localStorage.setItem(CACHE_KEY, JSON.stringify(stored));
    expect(readPublicDataCache()).toBeNull();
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

  it("設定された有効期限の境界と未来時刻を新しいキャッシュにしない", () => {
    vi.stubEnv("VITE_PUBLIC_DATA_CACHE_TTL_MS", "2000");
    const now = vi.spyOn(Date, "now").mockReturnValue(2_999);
    setCache(1_000);
    const cache = readPublicDataCache();
    if (!cache) throw new Error("fixture cache missing");
    expect(isPublicDataCacheFresh(cache)).toBe(true);
    now.mockReturnValue(3_000);
    expect(isPublicDataCacheFresh(cache)).toBe(false);
    now.mockReturnValue(999);
    expect(isPublicDataCacheFresh(cache)).toBe(false);
  });
});

describe("Cloudflare大会別JSON", () => {
  it("v2の一覧パスから大会詳細を読み込む", async () => {
    // 新形式の大会情報を静的JSONとして返すfetchを模擬します。
    const index = {
      "tournament-id": "sample-2026-11",
      "tournament-name": "合成大会",
      "held-on": "2026-11-20",
      month: "2026-11",
      "participant-ids": ["0001", "0002"],
      "top-four": ["0001", "0002"],
      "asset-path": "/data/tournaments/2026-11/sample-2026-11.json",
    };
    const detail = {
      "tournament-name": "合成大会",
      "held-on": "2026-11-20",
      "participant-ids": ["0001", "0002"],
      matches: [],
      ratings: [{ "player-id": "0001", rating: 1520, "rating-change": 20 }],
    };
    const fetchMock = vi.fn(async () => Response.json({
      version: 2,
      "tournament-id": index["tournament-id"],
      "tournament-name": index["tournament-name"],
      "held-on": index["held-on"],
      revision: 1,
      "public-data": detail,
      "private-data": { "key-id": "test-key", iv: "", ciphertext: "" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadTournamentDetail(index);
    expect(result.ratings).toEqual(detail.ratings);
    expect(fetchMock).toHaveBeenCalledWith(index["asset-path"], { cache: "no-store", signal: expect.any(AbortSignal) });
  });

  it("同じURLで開催日が修正されたら、古い大会JSONを再利用せず照合する", async () => {
    const previous = {
      "tournament-id": "rescheduled-fixture", "tournament-name": "合成大会", "held-on": "2026-11-20", month: "2026-11",
      "participant-ids": [], "top-four": [], "asset-path": "/data/tournaments/2026-11/rescheduled-fixture.json",
    };
    const next = { ...previous, "held-on": "2026-11-22" };
    const responseFor = (index: typeof previous, revision: number) => Response.json({
      version: 2, revision, "tournament-id": index["tournament-id"], "held-on": index["held-on"],
      "private-data": { "key-id": "fixture", iv: "", ciphertext: "" },
      "public-data": { "held-on": index["held-on"], "participant-ids": [], matches: [], ratings: [] },
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(responseFor(previous, 1))
      .mockResolvedValueOnce(responseFor(next, 2));
    vi.stubGlobal("fetch", fetchMock);

    await expect(loadTournamentDetail(previous)).resolves.toMatchObject({ "held-on": previous["held-on"] });
    const corrected = loadTournamentAssetV2(next);
    expect(loadTournamentAssetV2(next)).toBe(corrected);
    await expect(corrected).resolves.toMatchObject({ "held-on": next["held-on"], revision: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("配信された個別大会の対戦欄が壊れていれば拒否し、同じパスを再試行できる", async () => {
    const index = {
      "tournament-id": "retry-fixture", "tournament-name": "合成大会", "held-on": "2026-11-20", month: "2026-11",
      "participant-ids": [], "top-four": [], "asset-path": "/data/tournaments/2026-11/retry-fixture.json",
    };
    const base = {
      version: 2, revision: 1, "tournament-id": index["tournament-id"], "tournament-name": index["tournament-name"],
      "held-on": index["held-on"], "private-data": { "key-id": "fixture", iv: "", ciphertext: "" },
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({
        ...base, "public-data": { "held-on": index["held-on"], "participant-ids": [], matches: {}, ratings: [] },
      }))
      .mockResolvedValueOnce(Response.json({
        ...base, "public-data": { "held-on": index["held-on"], "participant-ids": [], matches: [], ratings: [] },
      }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadTournamentDetail(index)).rejects.toThrow("公開大会JSONと一覧の内容が一致");
    await expect(loadTournamentDetail(index)).resolves.toMatchObject({ matches: [], ratings: [] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("配列の中に壊れた対戦・レートがあれば拒否し、正常な再取得は表示できる", async () => {
    const index = {
      "tournament-id": "rows-fixture", "tournament-name": "合成大会", "held-on": "2026-11-20", month: "2026-11",
      "participant-ids": ["0001", "0002"], "top-four": [], "asset-path": "/data/tournaments/2026-11/rows-fixture.json",
    };
    const match = {
      "match-id": "match-fixture", "player-1-id": "0001", "player-2-id": "0002",
      phase: "qualifying", group: "A", round: "予選総当たり", "match-order": 1, "is-forfeit": false,
    };
    const rating = { "player-id": "0001", rating: 1500, "rating-change": 12 };
    const base = {
      version: 2, revision: 1, "tournament-id": index["tournament-id"], "tournament-name": index["tournament-name"],
      "held-on": index["held-on"], "private-data": { "key-id": "fixture", iv: "", ciphertext: "" },
    };
    const body = (matches: unknown[], ratings: unknown[]) => Response.json({
      ...base, "public-data": { "held-on": index["held-on"], "participant-ids": index["participant-ids"], matches, ratings },
    });
    const fetchMock = vi.fn().mockResolvedValueOnce(body([null], [rating]))
      .mockResolvedValueOnce(body([match], [{ ...rating, "rating-change": "12" }]))
      .mockResolvedValueOnce(body([match], [rating]));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(loadTournamentDetail(index)).rejects.toThrow("公開大会JSONと一覧の内容が一致");
      await expect(loadTournamentDetail(index)).rejects.toThrow("公開大会JSONと一覧の内容が一致");
      await expect(loadTournamentDetail(index)).resolves.toMatchObject({ matches: [match], ratings: [rating] });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("不正な大会パスは通信前に拒否する", async () => {
    // インデックスが不正でも任意のURLへアクセスしないことを確認します。
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadTournamentDetail({
      "tournament-id": "sample",
      "tournament-name": "合成大会",
      "held-on": "2026-11-20",
      month: "2026-11",
      "participant-ids": [],
      "top-four": [],
      "asset-path": "https://invalid.example/private.json",
    })).rejects.toThrow("パスが不正");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

const validPublicDocuments = makePublicDocumentFixtures();

it("公開JSONの合成原本はシナリオごとに独立し、統計を暗黙に配信しない", () => {
  const one = makePublicDocumentFixtures("fixture-one");
  const two = makePublicDocumentFixtures();
  one["/data/players.json"].players.push({ "player-id": "fixture-player", "public-name": "合成選手", "is-active": true });
  expect(one["/data/players.json"]["generated-at"]).toBe("fixture-one");
  expect(two["/data/players.json"]).toEqual({ version: 1, "generated-at": "", players: [] });
  expect(two["/data/statistics.json"]).toBeUndefined();
});

function publicDocumentFixture(path: string, overrides: Record<string, object> = {}) {
  const body = overrides[path] ?? validPublicDocuments[path];
  return body ? Response.json(body) : new Response(null, { status: 404 });
}

describe("公開大会一覧の受け取り", () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("型の違う大会を含む一覧を保存せず、誤った大会別の取得も行わない", async () => {
    const fetchMock = vi.fn(async (path: string, _options?: RequestInit) => publicDocumentFixture(path, {
      "/data/tournaments/index.json": { version: 1, "generated-at": "", tournaments: [{ "tournament-id": 1 }] },
    }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(refreshPublicData()).rejects.toThrow("公開大会一覧の形式");
    expect(localStorage.getItem(CACHE_KEY)).toBeNull();
    expect(fetchMock.mock.calls.filter(([path]) => path.includes("/tournaments/"))).toEqual([["/data/tournaments/index.json", { cache: "no-store", signal: expect.any(AbortSignal) }]]);
  });

  it("選手の取得失敗後も保留中のお知らせを再試行で共有し、完了後は取り直す", async () => {
    const noticesPath = "/data/notices.json";
    const playersPath = "/data/players.json";
    let failPlayers = true;
    let finishNotices!: (value: Response) => void;
    const pendingNotices = new Promise<Response>(resolve => { finishNotices = resolve; });
    let noticeReads = 0;
    const fetchMock = vi.fn(async (path: string) => {
      if (path === playersPath && failPlayers) return new Response(null, { status: 503 });
      if (path === noticesPath && ++noticeReads === 1) return pendingNotices;
      return publicDocumentFixture(path);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(refreshPublicData()).rejects.toThrow();
    expect(noticeReads).toBe(1);
    failPlayers = false;
    const retry = refreshPublicData();
    try {
      await vi.waitFor(() => {
        expect(fetchMock.mock.calls.filter(([path]) => path === playersPath)).toHaveLength(2);
      });
      expect(noticeReads).toBe(1);
    } finally {
      finishNotices(publicDocumentFixture(noticesPath));
      await retry;
    }
    expect(noticeReads).toBe(1);

    await refreshPublicData();
    expect(noticeReads).toBe(2);
  });

  it("旧版互換の空一覧を保存し、統計未配信なら空にする", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path: string) => {
      return publicDocumentFixture(path);
    }));
    const data = await refreshPublicData();
    expect(data.tournaments.tournaments).toEqual([]);
    expect(data.statisticsUnavailable).toBeUndefined();
    expect(readPublicDataCache()?.data.statistics.months).toEqual([]);
  });
});

describe("公開の選手・レート・パーツ・お知らせの受け取り", () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });


  it("旧公開パーツの採番省略と無効分類を、取得後も端末復元後もそのまま保つ", async () => {
    const path = "/data/parts.json";
    const parts = {
      version: 1, "updated-at": "2026-12-09T00:00:00Z",
      categories: [
        { "type-id": "Bl", name: "ブレード", "sort-order": 1, enabled: false },
        { "type-id": "Bi", name: "ビット", "sort-order": 2, enabled: true, "next-part-number": 8 },
      ],
      parts: [{ "part-id": "Bl-0001", "type-id": "Bl", "part-name-id": "0001", name: "合成パーツ", enabled: false }],
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => publicDocumentFixture(url, { [path]: parts })));

    expect((await refreshPublicData()).parts).toStrictEqual(parts);
    expect(readPublicDataCache()?.data.parts).toStrictEqual(parts);
  });

  const cases = [
    ["/data/players.json", { ...validPublicDocuments["/data/players.json"], players: [null] }, "公開選手一覧"],
    ["/data/rating-state.json", { ...validPublicDocuments["/data/rating-state.json"], players: { p1: null } }, "公開レート"],
    ["/data/parts.json", { ...validPublicDocuments["/data/parts.json"], categories: [true] }, "公開パーツ一覧"],
    ["/data/notices.json", { ...validPublicDocuments["/data/notices.json"], notices: [{ title: 1 }] }, "公開お知らせ"],
  ] as const;

  it.each(cases)("壊れた原本 %s は保存しない", async (failedPath, response, label) => {
    vi.stubGlobal("fetch", vi.fn(async (path: string) => {
      return publicDocumentFixture(path, { [failedPath]: response });
    }));
    await expect(refreshPublicData()).rejects.toThrow(label);
    expect(localStorage.getItem(CACHE_KEY)).toBeNull();
  });
});

describe("公開月別JSONと任意統計", () => {
  it.each(["省略", "空の内訳", "不正な採用率", "不正な上限設定", "不正なカスタム上限", "件数ゼロ", "不正な負の参加件数", "不正な小数の試合件数"])("公開統計の行と任意の内訳を検証する（%s）", async (mode) => {
    const invalid = mode.startsWith("不正");
    const row = {
      key: "sample", name: "合成パーツ", "adoption-count": 1, "adoption-denominator": 2,
      "adoption-rate": mode === "不正な採用率" ? "broken" : 50, wins: 2, losses: 1, "match-count": 3, "win-rate": null,
    };
    const tournament = {
      "scope-type": "tournament", "scope-key": "fixture", label: "合成大会",
      "participant-entry-count": mode === "不正な負の参加件数" ? -1 : mode === "件数ゼロ" ? 0 : 2,
      "registered-entry-count": mode === "件数ゼロ" ? 0 : 2, "registered-bey-count": mode === "件数ゼロ" ? 0 : 3,
      "coverage-rate": mode === "件数ゼロ" ? 0 : 100,
      "match-count": mode === "不正な小数の試合件数" ? 1.5 : mode === "件数ゼロ" ? 0 : 1,
      parts: [{ key: "blade", label: "ブレード", "sort-order": 1, "denominator-label": "合成", rows: [row],
        ...(mode === "空の内訳" ? { "sub-rows": [] } : {}),
      }],
      customs: [{
        type: "blade-bit", label: "合成カスタム", "top-limit": mode === "不正なカスタム上限" ? 0 : 5,
        "average-adoption-rate": 0, "overall-win-rate": null, ranking: [], scatter: [],
      }],
    };
    vi.stubGlobal("fetch", vi.fn(async (path: string) => publicDocumentFixture(path, {
      "/data/statistics.json": {
        version: 1, "generated-at": "2026-12-08", settings: { tournament: 5, month: 5, cumulative: mode === "不正な上限設定" ? 1.5 : 5 },
        tournaments: [tournament], months: [], cumulative: null,
      },
    })));
    const data = await refreshPublicData();
    expect(data.statistics.tournaments).toEqual(invalid ? [] : [tournament]);
    expect(data.statisticsUnavailable).toBe(invalid ? true : undefined);
    expect(data.ranking).toEqual([]);
    expect(readPublicDataCache()?.data.statistics.tournaments).toEqual(invalid ? [] : [tournament]);
  });
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("要求月と異なる月別JSONをキャッシュせず、同じ月を再試行できる", async () => {
    const envelope = {
      version: 1, "generated-at": "", tournaments: {},
      "private-data": { "key-id": "fixture", iv: "", ciphertext: "" },
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ ...envelope, month: "2026-01" }))
      .mockResolvedValueOnce(Response.json({ ...envelope, month: "2026-04" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadMonthlyTournamentData("2026-04")).rejects.toThrow("公開月別大会データの形式");
    await expect(loadMonthlyTournamentData("2026-04")).resolves.toMatchObject({ month: "2026-04" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("統計だけの一時的な失敗では直前の統計を保持し、再試行で更新する", async () => {
    let status = 200;
    let generatedAt = "2026-12-08";
    const fetchMock = vi.fn(async (path: string) => {
      if (path !== "/data/statistics.json") return publicDocumentFixture(path);
      return status === 200 ? Response.json({
        version: 1, "generated-at": generatedAt, settings: { tournament: 5, month: 5, cumulative: 5 },
        tournaments: [], months: [], cumulative: null,
      }) : new Response(null, { status });
    });
    vi.stubGlobal("fetch", fetchMock);
    const first = await refreshPublicData();
    status = 503;
    const unavailable = await refreshPublicData();
    expect(unavailable.statisticsUnavailable).toBe(true);
    expect(unavailable.statistics).toEqual(first.statistics);
    expect(readPublicDataCache()?.data.statisticsUnavailable).toBe(true);
    expect(unavailable.tournaments).toEqual(first.tournaments);
    status = 200;
    generatedAt = "2026-12-09";
    const recovered = await refreshPublicData();
    expect(recovered.statisticsUnavailable).toBeUndefined();
    expect(recovered.statistics["generated-at"]).toBe(generatedAt);
    expect(fetchMock.mock.calls.filter(([path]) => path === "/data/statistics.json")).toHaveLength(3);
  });

  it("正常な必須データを保持し、壊れた任意統計だけを空にする", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path: string) => publicDocumentFixture(path, {
      "/data/statistics.json": { version: 1, "generated-at": "", tournaments: "broken" },
    })));
    await expect(refreshPublicData()).resolves.toMatchObject({
      tournaments: { version: 1, tournaments: [] }, statistics: { tournaments: [], months: [], cumulative: null },
    });
    expect(readPublicDataCache()?.data.statistics.months).toEqual([]);
  });
});

describe("公開統計だけの再試行", () => {
  const path = "/data/statistics.json";
  const stats = { version: 1, "generated-at": "2026-12-09", settings: { tournament: 5, month: 5, cumulative: 5 },
    tournaments: [], months: [], cumulative: null };

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it.each(["全体のみ", "統計を共有"])("%s: 取得中に別タブが新規保存した内容を上書きしない", async mode => {
    localStorage.clear();
    let finish!: (response: Response) => void;
    const delayed = new Promise<Response>(resolve => { finish = resolve; });
    const fetcher = vi.fn(async (url: string) => url === path ? delayed : publicDocumentFixture(url));
    vi.stubGlobal("fetch", fetcher);
    const retry = mode === "統計を共有" ? retryPublicStatistics() : undefined;
    let refresh = retry ? undefined : refreshPublicData();
    setCache(200);
    const other = localStorage.getItem(CACHE_KEY);
    refresh ??= refreshPublicData();
    finish(Response.json(stats));
    await expect(refresh).resolves.toMatchObject({ statistics: stats });
    if (retry) await expect(retry).resolves.toEqual(stats);
    expect(localStorage.getItem(CACHE_KEY)).toBe(other);
    expect(fetcher.mock.calls.filter(([url]) => url === path)).toHaveLength(1);
  });

  it.each([100, 200])("統計待ちに別タブが保存した内容は時刻%sでも維持し、要求元に取得結果を返す", async cachedAt => {
    setCache(100);
    let finish!: (response: Response) => void;
    const delayed = new Promise<Response>(resolve => { finish = resolve; });
    const fetcher = vi.fn(() => delayed);
    vi.stubGlobal("fetch", fetcher);
    const retry = retryPublicStatistics();
    const other = JSON.stringify({
      "cached-at": cachedAt,
      data: { ...readPublicDataCache()?.data, statisticsUnavailable: false, statistics: { ...stats, "generated-at": "2026-12-10" } },
    });
    localStorage.setItem(CACHE_KEY, other);
    finish(Response.json(stats));
    await expect(retry).resolves.toEqual(stats);
    expect(localStorage.getItem(CACHE_KEY)).toBe(other);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("統計待ちに別タブで消したキャッシュは作り直さない", async () => {
    setCache(100);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(stats)));
    const retry = retryPublicStatistics();
    localStorage.removeItem(CACHE_KEY);
    await expect(retry).resolves.toEqual(stats);
    expect(localStorage.getItem(CACHE_KEY)).toBeNull();
  });

  it("次の操作では統計JSONだけを取り直し、必須データとキャッシュ時刻を変えない", async () => {
    let statisticsRespond = false;
    const fetchMock = vi.fn(async (url: string) => url !== path ? publicDocumentFixture(url)
      : statisticsRespond ? Response.json(stats) : new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const before = await refreshPublicData();
    expect(before.statisticsUnavailable).toBe(true);
    const oldCache = readPublicDataCache();
    fetchMock.mockClear();
    statisticsRespond = true;
    const a = retryPublicStatistics();
    const b = retryPublicStatistics();
    expect(a).toBe(b);
    await expect(a).resolves.toEqual(stats);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([path]);
    const expected = { ...before, statistics: stats };
    delete expected.statisticsUnavailable;
    expect(readPublicDataCache()).toEqual({ "cached-at": oldCache?.["cached-at"], data: expected });
  });

  it.each(["retry", "full"])("全体更新に重なっても統計を二重取得しない（先に%s）", async (first) => {
    let answer: (response: Response) => void = () => {};
    const pending = new Promise<Response>(resolve => { answer = resolve; });
    const fetchMock = vi.fn(async (url: string) => url === path ? pending : publicDocumentFixture(url));
    vi.stubGlobal("fetch", fetchMock);
    let full: ReturnType<typeof refreshPublicData>;
    let partial: ReturnType<typeof retryPublicStatistics>;
    if (first === "retry") {
      partial = retryPublicStatistics();
      full = refreshPublicData();
    } else {
      full = refreshPublicData();
      partial = retryPublicStatistics();
    }
    answer(Response.json(stats));
    await expect(partial).resolves.toEqual(stats);
    await expect(full).resolves.toMatchObject({ statistics: stats });
    expect(fetchMock.mock.calls.filter(([url]) => url === path)).toHaveLength(1);
    expect(readPublicDataCache()?.data.statistics).toEqual(stats);
  });
});

describe("公開データの同時再読込", () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("同時に要求しても同じ読込を利用し、完了後は次の読込を開始できる", async () => {
    const fetchMock = vi.fn(async (path: string) => publicDocumentFixture(path));
    vi.stubGlobal("fetch", fetchMock);
    const first = refreshPublicData();
    const second = refreshPublicData();
    expect(second).toBe(first);
    await Promise.all([first, second]);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(refreshPublicData()).not.toBe(first);
    await refreshPublicData();
    expect(fetchMock).toHaveBeenCalledTimes(12);
  });

  it.each(["大会別", "月別（パス未設定）", "月別（パス空文字）"])("%s: ランキングの前回比と大会画面を開く操作が同じ通信を使う", async (format) => {
    const month = "2026-03";
    const id = "concurrent-ranking-history";
    const heldOn = "2026-03-03";
    const path = format === "大会別" ? `/data/tournaments/${month}/${id}.json` : `/data/tournaments/${month}.json`;
    const index = {
      "tournament-id": id, "tournament-name": "合成大会", "held-on": heldOn, month,
      "participant-ids": ["0001"], "top-four": [],
      ...(format === "大会別" ? { "asset-path": path } : {}),
      ...(format === "月別（パス空文字）" ? { "asset-path": "" } : {}),
    };
    const detail = {
      "tournament-name": "合成大会", "held-on": heldOn, "participant-ids": ["0001"],
      matches: [], ratings: [{ "player-id": "0001", rating: 1520, "rating-change": 20 }],
    };
    const envelope = { "key-id": "fixture", iv: "", ciphertext: "" };
    let respond: (value: Response) => void = () => { throw new Error("response pending"); };
    const delayed = new Promise<Response>((resolve) => { respond = resolve; });
    const fetchMock = vi.fn((url: string) => url === path ? delayed : Promise.resolve(publicDocumentFixture(url, {
      "/data/tournaments/index.json": { version: 1, "generated-at": "", tournaments: [index] },
      "/data/rating-state.json": {
        version: 1, "last-tournament-id": id, "updated-at": "",
        players: { "0001": { rating: 1520, deviation: 200, volatility: 0.06 } },
      },
    })));
    vi.stubGlobal("fetch", fetchMock);
    const loadingRanking = refreshPublicData();
    const loadingHistory = loadTournamentDetail(index);
    respond(Response.json(format === "大会別" ? {
      version: 2, revision: 1, "tournament-id": id, "tournament-name": "合成大会", "held-on": heldOn,
      "public-data": detail, "private-data": envelope,
    } : {
      version: 1, month, "generated-at": "", tournaments: { [id]: detail }, "private-data": envelope,
    }));
    await expect(loadingHistory).resolves.toMatchObject(detail);
    await expect(loadingRanking).resolves.toMatchObject({ ranking: [{ "rating-change": 20 }] });
    await expect(loadTournamentDetail(index)).resolves.toMatchObject(detail);
    expect(fetchMock.mock.calls.filter(([url]) => url === path)).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it("最新大会の詳細だけ失敗しても確定ランキングと大会一覧を維持し、再試行で前回比を復元する", async () => {
    const month = "2026-04", id = "ranking-optional-movement", heldOn = "2026-04-11";
    const path = `/data/tournaments/${month}/${id}.json`;
    const index = { "tournament-id": id, "tournament-name": "合成大会", "held-on": heldOn, month,
      "participant-ids": ["0001", "0002"], "top-four": [], "asset-path": path };
    const rate = (rating: number) => ({ rating, deviation: 200, volatility: 0.06 });
    const overrides = {
      "/data/tournaments/index.json": { version: 1, "generated-at": "", tournaments: [index] },
      "/data/rating-state.json": { version: 1, "last-tournament-id": id, "updated-at": "",
        players: { "0001": rate(1520), "0002": rate(1500), "0003": rate(1490) } },
    };
    const detail = {
      version: 2, revision: 1, "tournament-id": id, "tournament-name": index["tournament-name"], "held-on": heldOn,
      "public-data": { "tournament-name": index["tournament-name"], "held-on": heldOn,
        "participant-ids": ["0001", "0002"], matches: [],
        ratings: [
          { "player-id": "0001", rating: 1520, "rating-change": 20 },
          { "player-id": "0002", rating: 1500, "rating-change": 0 },
        ],
      },
      "private-data": { "key-id": "fixture", iv: "", ciphertext: "" },
    };
    let fails = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url !== path ? publicDocumentFixture(url, overrides)
      : fails ? new Response(null, { status: 503 }) : Response.json(detail)));
    const failedDetail = await refreshPublicData();
    expect(failedDetail.tournaments.tournaments).toEqual([index]);
    expect(failedDetail.ranking).toEqual([
      { "player-id": "0001", rating: 1520, "rating-change": null },
      { "player-id": "0002", rating: 1500, "rating-change": null },
      { "player-id": "0003", rating: 1490, "rating-change": null },
    ]);
    expect(readPublicDataCache()?.data.ranking).toEqual(failedDetail.ranking);
    fails = false;
    expect((await refreshPublicData()).ranking.map(entry => entry["rating-change"])).toEqual([20, 0, 0]);
  });

  it("端末へキャッシュを保存できなくても取得した公開データを使える", async () => {
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("fixture storage full", "QuotaExceededError");
    });
    const fetchMock = vi.fn(async (path: string) => publicDocumentFixture(path));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await expect(refreshPublicData()).resolves.toMatchObject({ ranking: [] });
      expect(set).toHaveBeenCalledWith(CACHE_KEY, expect.any(String));
      expect(fetchMock).toHaveBeenCalledTimes(6);
    } finally {
      set.mockRestore();
    }
  });

  it("失敗を共有しても、次の操作では取り直せる", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const first = refreshPublicData();
    const second = refreshPublicData();
    expect(second).toBe(first);
    await expect(first).rejects.toThrow("503");
    vi.stubGlobal("fetch", vi.fn(async (path: string) => publicDocumentFixture(path)));
    await expect(refreshPublicData()).resolves.toMatchObject({ ranking: [] });
  });
});

describe("公開データを再読込した後の大会キャッシュ", () => {
  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  const month = "2026-02";
  const index = {
    "tournament-id": "cache-fixture", "tournament-name": "合成大会", "held-on": "2026-02-02", month,
    "participant-ids": [], "top-four": [], "asset-path": "/data/tournaments/2026-02/cache-fixture.json",
  };
  const envelope = { "key-id": "fixture", iv: "", ciphertext: "" };
  const cases = [
    {
      type: "月別", load: () => loadMonthlyTournamentData(month), path: "/data/tournaments/2026-02.json",
      body: { version: 1, month, "generated-at": "", tournaments: {}, "private-data": envelope },
    },
    {
      type: "大会別", load: () => loadTournamentAssetV2(index), path: index["asset-path"],
      body: {
        version: 2, revision: 1, "tournament-id": index["tournament-id"], "tournament-name": index["tournament-name"],
        "held-on": index["held-on"], "private-data": envelope,
        "public-data": { "held-on": index["held-on"], "participant-ids": [], matches: [], ratings: [] },
      },
    },
  ];

  it("全体更新前に共有した月別JSONが遅れて一覧とずれても、更新後の同月キャッシュを消さない", async () => {
    const { "asset-path": path, ...monthlyIndex } = index;
    const monthlyPath = path.slice(0, path.lastIndexOf("/")) + ".json";
    const detail = { "held-on": index["held-on"], "participant-ids": [], matches: [], ratings: [] };
    const response = (tournaments: object) => Response.json({
      version: 1, month, "generated-at": "", tournaments, "private-data": envelope,
    });
    let finishOld!: (response: Response) => void;
    const oldResponse = new Promise<Response>(resolve => { finishOld = resolve; });
    let requests = 0;
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url !== monthlyPath) return Promise.resolve(publicDocumentFixture(url));
      requests += 1;
      return requests === 1 ? oldResponse : Promise.resolve(response({ [index["tournament-id"]]: detail }));
    }));
    await refreshPublicData();
    const oldReaders = [loadTournamentDetail(monthlyIndex), loadTournamentDetail(monthlyIndex)];
    await refreshPublicData();
    const latest = loadMonthlyTournamentData(month);
    await expect(loadTournamentDetail(monthlyIndex)).resolves.toMatchObject(detail);
    finishOld(response({}));
    await Promise.all(oldReaders.map(reader => expect(reader).rejects.toThrow("月別データに見つかりません")));
    expect(loadMonthlyTournamentData(month)).toBe(latest);
    expect(requests).toBe(2);
  });

  it.each(cases)("$type: 必須JSONの再読込が失敗した場合は大会キャッシュを保ち、成功時だけ入れ替える", async ({ load, path, body }) => {
    let playersResponse: Promise<Response> | undefined;
    let failStatistics = false;
    let fixtureRequests = 0;
    const fetchMock = vi.fn((url: string) => {
      if (url === "/data/players.json" && playersResponse) return playersResponse;
      if (url === "/data/statistics.json" && failStatistics) {
        return Promise.resolve(new Response(null, { status: 503 }));
      }
      if (url !== path) return Promise.resolve(publicDocumentFixture(url));
      fixtureRequests += 1;
      return Promise.resolve(Response.json(body));
    });
    vi.stubGlobal("fetch", fetchMock);
    await refreshPublicData();
    const old = load();
    await old;
    const oldCache = readPublicDataCache();

    let finishPlayers!: (response: Response) => void;
    playersResponse = new Promise(resolve => { finishPlayers = resolve; });
    const refresh = refreshPublicData();
    const failed = expect(refresh).rejects.toThrow("503");
    const whilePending = load();
    finishPlayers(new Response(null, { status: 503 }));
    await failed;
    expect(whilePending).toBe(old);
    expect(load()).toBe(old);
    expect(fixtureRequests).toBe(1);
    expect(readPublicDataCache()).toEqual(oldCache);

    playersResponse = undefined;
    failStatistics = true;
    expect(await refreshPublicData()).toHaveProperty("statisticsUnavailable", true);
    const fresh = load();
    expect(fresh).not.toBe(old);
    await fresh;
    expect(load()).toBe(fresh);
    expect(fixtureRequests).toBe(2);
  });

  it.each(cases)("$type: 古い通信の失敗は再読込後のキャッシュを消さない", async ({ load, path, body }) => {
    let rejectOld: (error: Error) => void = () => { throw new Error("fixture not started"); };
    const oldResponse = new Promise<Response>((_, reject) => { rejectOld = reject; });
    let fixtureRequests = 0;
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url !== path) return Promise.resolve(publicDocumentFixture(url));
      fixtureRequests += 1;
      return fixtureRequests === 1 ? oldResponse : Promise.resolve(Response.json(body));
    }));
    const staleResult = expect(load()).rejects.toThrow("old fixture response");
    await refreshPublicData();
    const fresh = load();
    await fresh;
    rejectOld(new Error("old fixture response"));
    await staleResult;
    expect(load()).toBe(fresh);
    expect(fixtureRequests).toBe(2);
  });
});


describe("月別キャッシュと一覧のずれ", () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it.each(["欠落", "開催日変更", "順位の型不正"])("%s: 一覧に合わない月別JSONを次の操作で再取得する", async (reason) => {
    const month = reason === "欠落" ? "2026-07" : reason === "開催日変更" ? "2026-08" : "2026-09";
    const index = {
      "tournament-id": "retry", "tournament-name": "合成大会", "held-on": month + "-02", month,
      "participant-ids": ["0001"], "top-four": [],
    };
    const detail = {
      "tournament-name": "合成大会", "held-on": index["held-on"], "participant-ids": ["0001"],
      matches: [], ratings: [],
    };
    const response = (tournaments: object) => Response.json({
      version: 1, month, "generated-at": "", tournaments, "private-data": { "key-id": "fixture", iv: "", ciphertext: "" },
    });
    const malformed = reason === "欠落" ? {} : { retry: reason === "開催日変更"
      ? { ...detail, "held-on": month + "-01" }
      : { ...detail, "placement-player-ids": { "0": "0001" } } };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(malformed))
      .mockResolvedValueOnce(response({ retry: detail }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadTournamentDetail(index)).rejects.toThrow("月別データ");
    await expect(loadTournamentDetail(index)).resolves.toEqual(detail);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
