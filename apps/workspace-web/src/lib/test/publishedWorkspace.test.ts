import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { decryptJson } from "@shared/crypto";
import type {
  MatchRecord,
  MonthlyTournamentData,
  PrivateDataKeyDocument,
  PublicTournamentIndexData,
  RatingStateDocument,
  TournamentRecord,
} from "@shared/types";
import { STATIC_PUBLICATION_PATHS as PATHS } from "@shared/static-publication-paths.mjs";
import { buildMonthlyTournamentData } from "@core/static-data";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import {
  loadConfirmedStaticWorkspace,
  loadInitialPublishedWorkspaceData,
  loadPublishedWorkspaceData,
  loadPublishedRatingState,
} from "../publishedWorkspace";

// 月別JSONの暗号化・復号だけを模擬し、保存と復元のフィールド対応をテストします。
vi.mock("@shared/crypto", () => ({
  encryptJson: async (value: unknown, keyId: string) => ({
    "key-id": keyId,
    iv: "test-iv",
    ciphertext: JSON.stringify(value),
  }),
  decryptJson: vi.fn(async (payload: { ciphertext: string }) => JSON.parse(payload.ciphertext) as unknown),
}));

const keyDocument: PrivateDataKeyDocument = {
  "active-key-id": "test-key",
  keys: { "test-key": "test-value" },
  "updated-at": "2026-11-11",
};

const ratings: RatingStateDocument = {
  version: 1,
  "last-tournament-id": "sample",
  "updated-at": "2026-11-11",
  players: {},
};

const index: PublicTournamentIndexData = {
  version: 1,
  "generated-at": "2026-11-11",
  tournaments: [{
    "tournament-id": "sample",
    "tournament-name": "テスト大会",
    "held-on": "2026-11-11",
    month: "2026-11",
    "participant-ids": ["p1", "p2"],
    "top-four": ["p1", "p2"],
  }],
};

function tournament(): TournamentRecord {
  return {
    "tournament-id": "sample",
    "tournament-name": "テスト大会",
    "created-by-uid": "original-creator",
    "owner-uid": "lead-manager",
    "manager-uids": ["co-host-a", "co-host-b"],
    "held-on": "2026-11-11",
    "participant-ids": ["p1", "p2"],
    "tournament-format": "league-and-tournament",
    "preliminary-league-count": 1,
    "preliminary-match-count": 1,
    "finals-advance-mode": "standard",
    "finals-advance-counts": { A: 2 },
    "finals-third-place-match": false,
    "collect-bey-data": false,
    "preliminary-groups": { A: ["p1", "p2"] },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": { A: ["p1", "p2"] },
    "preliminary-finalized-at": "2026-11-11",
    "placement-player-ids": ["p1", "p2"],
    "bey-entries": {},
    "finalized-at": "2026-11-11",
    "created-at": "2026-11-11",
    "updated-at": "2026-11-11",
    revision: 2,
  };
}

function matches(): MatchRecord[] {
  return [{
    "match-id": "match-1",
    "player-1-management-id": "p1",
    "player-2-management-id": "p2",
    "player-1-score": 4,
    "player-2-score": 1,
    "round-name": "予選総当たり",
    "group-name": "A",
    "is-forfeit": false,
    "match-order": 1,
    status: "completed",
    "created-at": "2026-11-11",
    "updated-at": "2026-11-11",
  }];
}

/** URLから必要な公開ファイルを返す、fetchの模擬関数を生成します。 */
function stubPublishedFiles(files: Record<string, unknown>, responseStatus = 200) {
  const fetchMock = vi.fn(async (input: string | URL | Request, _options?: RequestInit) => {
    const path = new URL(String(input), "https://test.invalid").pathname;
    const value = files[path];
    if (!Object.hasOwn(files, path)) {
      return {
        ok: false,
        status: 404,
        json: async () => { throw new Error("not found"); },
      };
    }
    return { ok: responseStatus === 200, status: responseStatus, json: async () => value };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function publishedFiles(): Promise<Record<string, unknown>> {
  const bundle: TournamentBundle = { tournament: tournament(), matches: matches() };
  const monthly = await buildMonthlyTournamentData("2026-11", [bundle], keyDocument);
  return {
    "/data/tournaments/index.json": index,
    "/data/rating-state.json": ratings,
    "/data/tournaments/2026-11.json": monthly,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

async function sameMonthFiles(
  version: 1 | 2,
  tournaments: { id: string; heldOn: string; createdAt: string }[],
) {
  const bundles: TournamentBundle[] = tournaments.map(({ id, heldOn, createdAt }) => ({
    tournament: { ...tournament(), "tournament-id": id, "held-on": heldOn, "created-at": createdAt },
    matches: matches(),
  }));
  const monthly = await buildMonthlyTournamentData("2026-11", bundles, keyDocument);
  const plaintext = JSON.parse(monthly["private-data"].ciphertext);
  const files: Record<string, unknown> = {
    "/data/rating-state.json": ratings,
    "/data/tournaments/index.json": {
      ...index, version, "publish-revision": 9,
      tournaments: tournaments.map(({ id, heldOn }) => ({
        ...index.tournaments[0], "tournament-id": id, "held-on": heldOn,
        ...(version === 2 ? { "asset-path": `/data/tournaments/2026-11/${id}.json` } : {}),
      })),
    },
  };
  if (version === 1) files["/data/tournaments/2026-11.json"] = monthly;
  else for (const { id, heldOn } of tournaments) {
    files[`/data/tournaments/2026-11/${id}.json`] = {
      version: 2, "tournament-id": id, "tournament-name": tournament()["tournament-name"], "held-on": heldOn,
      revision: 2, "public-data": monthly.tournaments[id],
      "private-data": { ...monthly["private-data"], ciphertext: JSON.stringify(plaintext.tournaments[id]) },
    };
  }
  return files;
}

it.each([1, 2] as const)("公開形式 v%i の初回読込は同月2大会の詳細をファイル単位で一度だけ取得する", async version => {
  const files = await sameMonthFiles(version, [
    { id: "first", heldOn: "2026-11-04", createdAt: "2026-11-03" },
    { id: "second", heldOn: "2026-11-11", createdAt: "2026-11-10" },
  ]);
  const fetchMock = stubPublishedFiles(files);
  const loadKeys = vi.fn(async () => keyDocument);
  const result = await loadInitialPublishedWorkspaceData(loadKeys);
  expect(result).toMatchObject({
    state: "ready",
    data: { tournaments: [
      { tournament: { "tournament-id": "second" } },
      { tournament: { "tournament-id": "first" } },
    ] },
  });
  expect(loadKeys).toHaveBeenCalledTimes(1);
  const paths = fetchMock.mock.calls.map(([url]) => new URL(String(url), "https://fixture.invalid").pathname);
  const details = version === 1
    ? ["/data/tournaments/2026-11.json"]
    : ["/data/tournaments/2026-11/first.json", "/data/tournaments/2026-11/second.json"];
  expect(paths.sort()).toEqual([
    "/data/tournaments/index.json", "/data/rating-state.json", "/data/notices.json", ...details,
  ].sort());
});

it.each([1, 2] as const)("公開形式 v%i では新しい開催日・作成日時の順に復元する", async version => {
  const tournaments = [
    { id: "older", heldOn: "2026-11-04", createdAt: "2026-11-06" },
    { id: "newer", heldOn: "2026-11-11", createdAt: "2026-11-09" },
    { id: "newer-created-later", heldOn: "2026-11-11", createdAt: "2026-11-10" },
  ];
  const files = await sameMonthFiles(version, tournaments);
  stubPublishedFiles(files);
  const restored = await loadPublishedWorkspaceData(keyDocument);
  expect(restored.tournaments.map(bundle => bundle.tournament["tournament-id"]))
    .toEqual(["newer-created-later", "newer", "older"]);
  expect(restored["cloudflare-preview-revision"]).toBe(version === 2 ? 9 : undefined);
  expect(restored.tournaments.map(bundle => bundle.matches[0]["player-1-score"])).toEqual([4, 4, 4]);
});

describe("公開済み大会の完全復元", () => {
  it("公開JSONから進出数・3位決定戦・ベイ収集設定を欠落なく復元する", async () => {
    stubPublishedFiles(await publishedFiles());
    const data = await loadPublishedWorkspaceData(keyDocument);
    expect(data.tournaments).toHaveLength(1);
    expect(data.tournaments[0].tournament["finals-advance-counts"]).toEqual({ A: 2 });
    expect(data.tournaments[0].tournament["finals-third-place-match"]).toBe(false);
    expect(data.tournaments[0].tournament["collect-bey-data"]).toBe(false);
    expect(data.tournaments[0].tournament["created-by-uid"]).toBe("original-creator");
    expect(data.tournaments[0].tournament["owner-uid"]).toBe("lead-manager");
    expect(data.tournaments[0].tournament["manager-uids"]).toEqual(["co-host-a", "co-host-b"]);
    expect(data.tournaments[0].matches).toMatchObject([{
      "match-id": "match-1",
      "player-1-score": 4,
      "player-2-score": 1,
    }]);
  });

  it("追加フィールドのない旧大会では既定値を引き継ぐ", async () => {
    const files = await publishedFiles();
    const monthly = files["/data/tournaments/2026-11.json"] as MonthlyTournamentData;
    delete monthly.tournaments.sample["finals-advance-counts"];
    delete monthly.tournaments.sample["finals-third-place-match"];
    delete monthly.tournaments.sample["collect-bey-data"];
    stubPublishedFiles(files);
    const restored = await loadPublishedWorkspaceData(keyDocument);
    expect(restored.tournaments[0].tournament["finals-advance-counts"]).toBeUndefined();
    expect(restored.tournaments[0].tournament["finals-third-place-match"]).toBe(true);
    expect(restored.tournaments[0].tournament["collect-bey-data"]).toBe(true);
  });

  it("公開データがすべて存在しない場合だけ、初期状態として返す", async () => {
    stubPublishedFiles({});
    const getKeys = vi.fn(async () => keyDocument);
    await expect(loadInitialPublishedWorkspaceData(getKeys)).resolves.toEqual({
      state: "empty",
    });
    expect(getKeys).not.toHaveBeenCalled();
  });

  it.each([false, 0, "", null])("成功応答の不正な一覧 %j は未配信と区別する", async invalid => {
    stubPublishedFiles({ "/data/tournaments/index.json": invalid });
    const getKeys = vi.fn(async () => keyDocument);
    await expect(loadInitialPublishedWorkspaceData(getKeys)).rejects.toThrow("の形式が不正です。");
    expect(getKeys).not.toHaveBeenCalled();
  });

  it("空の大会一覧と正常なレートJSONが存在する場合は正常な読み込みとなる", async () => {
    stubPublishedFiles({
      "/data/tournaments/index.json": { ...index, tournaments: [] },
      "/data/rating-state.json": ratings,
    });
    const getKeys = vi.fn(async () => keyDocument);
    const loaded = await loadInitialPublishedWorkspaceData(getKeys);
    expect(loaded.state).toBe("ready");
    if (loaded.state === "ready") {
      expect(loaded.data.tournaments).toHaveLength(0);
    }
    expect(getKeys).not.toHaveBeenCalled();
  });

  it("選手ごとのレートを確認し、最終参加日のない旧データも維持する", async () => {
    const published = {
      ...ratings,
      players: {
        old: { rating: 1500, deviation: 50, volatility: 0.06 },
        current: { rating: 1520, deviation: 40, volatility: 0.05, "last-participated-on": "2026-11-11" },
      },
    };
    const fetchMock = stubPublishedFiles({ "/data/rating-state.json": published });
    await expect(loadPublishedRatingState()).resolves.toEqual(published);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [1, { p1: { rating: "1500", deviation: 50, volatility: 0.06 } }],
    [1, { p1: { rating: 1500, deviation: 50 } }],
    [1, { p1: { rating: 1500, deviation: 50, volatility: 0.06, "last-participated-on": 20261111 } }],
    [1, { p1: null }],
    [2, {}],
  ])("レートの行や版が不正なら、単独読込と管理画面の初期読込の両方で止める (%#)", async (version, players) => {
    const fetchMock = stubPublishedFiles({
      "/data/tournaments/index.json": index,
      "/data/rating-state.json": { ...ratings, version, players },
    });
    const getKeys = vi.fn(async () => keyDocument);
    await expect(loadPublishedRatingState()).rejects.toThrow("レートデータの形式が不正");
    await expect(loadInitialPublishedWorkspaceData(getKeys)).rejects.toThrow("レートデータの形式が不正");
    expect(getKeys).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/2026-11.json"))).toBe(false);
  });

  it("404のお知らせは任意で、正常なお知らせはそのまま取り込む", async () => {
    const documents = {
      "/data/tournaments/index.json": { ...index, tournaments: [] },
      "/data/rating-state.json": ratings,
    };
    const getKeys = vi.fn(async () => keyDocument);
    stubPublishedFiles(documents);
    await expect(loadInitialPublishedWorkspaceData(getKeys)).resolves.toMatchObject({
      state: "ready", data: { notices: [] },
    });
    const notice = {
      "notice-id": "fixture-notice", "published-on": "2026-11-11", title: "合成お知らせ",
      url: "", "created-at": "", "updated-at": "",
    };
    stubPublishedFiles({ ...documents, "/data/notices.json": { version: 1, "generated-at": "", notices: [notice] } });
    await expect(loadInitialPublishedWorkspaceData(getKeys)).resolves.toMatchObject({
      state: "ready", data: { notices: [notice] },
    });
    expect(getKeys).not.toHaveBeenCalled();
  });

  it.each([
    { version: 1, "generated-at": "", notices: [null] },
    { version: 1, "generated-at": "", notices: [{ "notice-id": "fixture", title: 1 }] },
    { version: 1, notices: [] },
    { version: 1.5, "generated-at": "", notices: [] },
  ])("破損したお知らせJSONを空の一覧として扱わず、復元前に停止する (%#)", async (notices) => {
    stubPublishedFiles({
      "/data/tournaments/index.json": index,
      "/data/rating-state.json": ratings,
      "/data/notices.json": notices,
    });
    const getKeys = vi.fn(async () => keyDocument);
    await expect(loadInitialPublishedWorkspaceData(getKeys)).rejects.toThrow("お知らせデータの形式が不正");
    expect(getKeys).not.toHaveBeenCalled();
  });

  it("お知らせだけのHTTP失敗は404扱いにしない", async () => {
    const fetchMock = stubPublishedFiles({
      "/data/tournaments/index.json": { ...index, tournaments: [] },
      "/data/rating-state.json": ratings,
    });
    const initialFetch = fetchMock.getMockImplementation();
    if (!initialFetch) throw new Error("合成応答が設定されていません。");
    fetchMock.mockImplementation(async input => String(input).endsWith("/data/notices.json")
      ? { ok: false, status: 503, json: async () => { throw new Error("unexpected response read"); } }
      : initialFetch(input));
    const getKeys = vi.fn(async () => keyDocument);
    await expect(loadInitialPublishedWorkspaceData(getKeys)).rejects.toThrow("503");
    expect(getKeys).not.toHaveBeenCalled();
  });

  it("一覧とレートの片方だけが欠けていれば、初期状態として扱わない", async () => {
    stubPublishedFiles({ "/data/rating-state.json": ratings });
    await expect(loadInitialPublishedWorkspaceData(async () => keyDocument))
      .rejects.toThrow("片方だけ");
  });

  it("月別JSONが欠落した場合は大会データを飛ばさずに失敗する", async () => {
    stubPublishedFiles({
      "/data/tournaments/index.json": index,
      "/data/rating-state.json": ratings,
    });
    await expect(loadInitialPublishedWorkspaceData(async () => keyDocument))
      .rejects.toThrow("404");
  });

  it.each([
    { month: "2026-10" },
    { "generated-at": null },
    { tournaments: [] },
    { "private-data": { "key-id": "test-key", iv: 123, ciphertext: "{}" } },
  ])("要求月または月別JSONの構造が不正なら復号に進まない (%o)", async (changes) => {
    const files = await publishedFiles();
    files["/data/tournaments/2026-11.json"] = {
      ...files["/data/tournaments/2026-11.json"] as MonthlyTournamentData, ...changes,
    };
    vi.mocked(decryptJson).mockClear();
    stubPublishedFiles(files);
    const getKeys = vi.fn(async () => keyDocument);
    await expect(loadInitialPublishedWorkspaceData(getKeys)).rejects.toThrow("公開月別大会データの形式");
    expect(getKeys).not.toHaveBeenCalled();
    expect(decryptJson).not.toHaveBeenCalled();
  });

  it("月別JSONで参照された大会の公開行が不正なら復号に進まない", async () => {
    const files = await publishedFiles();
    const monthly = files["/data/tournaments/2026-11.json"] as MonthlyTournamentData;
    files["/data/tournaments/2026-11.json"] = { ...monthly, tournaments: {
      sample: { ...monthly.tournaments.sample, matches: [{ ...monthly.tournaments.sample.matches[0], "player-1-id": undefined }] },
    } };
    vi.mocked(decryptJson).mockClear();
    stubPublishedFiles(files);
    await expect(loadPublishedWorkspaceData(keyDocument)).rejects.toThrow("公開データに不整合");
    expect(decryptJson).not.toHaveBeenCalled();
  });

  it.each([
    [{ results: { "match-1": ["4", 1] }, "bey-entries": {} }, "スコア形式が不正"],
    [{ results: { "match-1": [4, 1] }, "bey-entries": [] }, "詳細データが不正"],
    [{ results: { "match-1": [4, 1] }, "bey-entries": { p1: [{ parts: [9] }] } }, "詳細データが不正"],
    [{ results: { "match-1": [4, 1] }, "bey-entries": {}, "rating-changes-by-match": { "match-1": { p1: "2" } } }, "詳細データが不正"],
  ] as const)("復号後の不正な試合結果やベイ構成を復元しない (%#)", async (entry, message) => {
    const files = await publishedFiles();
    const monthly = files["/data/tournaments/2026-11.json"] as MonthlyTournamentData;
    monthly["private-data"].ciphertext = JSON.stringify({ tournaments: { sample: entry } });
    stubPublishedFiles(files);
    await expect(loadPublishedWorkspaceData(keyDocument)).rejects.toThrow(message);
  });

  it("旧試合の未記録のスコア(null)を数値に置き換えない", async () => {
    const files = await publishedFiles();
    const monthly = files["/data/tournaments/2026-11.json"] as MonthlyTournamentData;
    monthly["private-data"].ciphertext = JSON.stringify({ tournaments: {
      sample: { results: { "match-1": [null, 0] }, "bey-entries": {} },
    } });
    stubPublishedFiles(files);
    const restored = await loadPublishedWorkspaceData(keyDocument);
    expect(restored.tournaments[0].matches[0]).toMatchObject({ "player-1-score": null, "player-2-score": 0 });
  });

  it.each([
    [{ "placement-player-ids": "fixture" }, "公開データに不整合"],
    [{ "preliminary-groups": { A: "fixture" } }, "公開大会属性の形式が不正"],
    [{ "finals-advance-mode": "unknown" }, "公開大会属性の形式が不正"],
    [{ "created-at": null }, "公開大会属性の形式が不正"],
  ] as const)("管理復元に必要な公開大会属性が不正なら復号前に止める (%o)", async (changes, message) => {
    const files = await publishedFiles();
    const monthly = files["/data/tournaments/2026-11.json"] as MonthlyTournamentData;
    files["/data/tournaments/2026-11.json"] = { ...monthly, tournaments: {
      sample: { ...monthly.tournaments.sample, ...changes },
    } };
    vi.mocked(decryptJson).mockClear();
    stubPublishedFiles(files);
    await expect(loadPublishedWorkspaceData(keyDocument)).rejects.toThrow(message);
    expect(decryptJson).not.toHaveBeenCalled();
  });

  it("暗号化された非公開大会が欠落した場合も失敗する", async () => {
    const files = await publishedFiles();
    const monthly = files["/data/tournaments/2026-11.json"] as MonthlyTournamentData;
    monthly["private-data"].ciphertext = JSON.stringify({ tournaments: {} });
    stubPublishedFiles(files);
    await expect(loadPublishedWorkspaceData(keyDocument)).rejects.toThrow("揃っていません");
  });

  it("非公開の試合スコアが欠けた場合は失敗する", async () => {
    const files = await publishedFiles();
    const monthly = files["/data/tournaments/2026-11.json"] as MonthlyTournamentData;
    monthly["private-data"].ciphertext = JSON.stringify({
      tournaments: { sample: { results: {}, "bey-entries": {} } },
    });
    stubPublishedFiles(files);
    await expect(loadPublishedWorkspaceData(keyDocument)).rejects.toThrow("結果が見つかりません");
  });

  it("通信エラーは空状態として扱わない", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    await expect(loadInitialPublishedWorkspaceData(async () => keyDocument))
      .rejects.toThrow("network down");
  });
});

describe("Cloudflare大会別JSONの復元", () => {
  it("v2の大会別暗号文から管理者・試合結果まで完全に復元する", async () => {
    // 移行後も管理者UIDは平文ではなく暗号文にだけ保持します。
    const original = tournament();
    const publicData = {
      ...original,
      "created-by-uid": undefined,
      "owner-uid": undefined,
      "manager-uids": undefined,
      matches: [{
        "match-id": "match-1",
        "player-1-id": "p1",
        "player-2-id": "p2",
        phase: "qualifying",
        group: "A",
        round: "予選総当たり",
        "match-order": 1,
        "is-forfeit": false,
      }],
      ratings: [],
    };
    const assetPath = "/data/tournaments/2026-11/sample.json";
    stubPublishedFiles({
      "/data/tournaments/index.json": {
        ...index,
        version: 2,
        tournaments: [{ ...index.tournaments[0], "asset-path": assetPath }],
      },
      "/data/rating-state.json": ratings,
      [assetPath]: {
        version: 2,
        "tournament-id": "sample",
        "tournament-name": original["tournament-name"],
        "held-on": original["held-on"],
        revision: 2,
        "public-data": publicData,
        "private-data": {
          "key-id": "test-key",
          iv: "test-iv",
          ciphertext: JSON.stringify({
            results: { "match-1": [4, 1] },
            "bey-entries": {},
            "created-by-uid": original["created-by-uid"],
            "owner-uid": original["owner-uid"],
            "manager-uids": original["manager-uids"],
          }),
        },
      },
    });

    const restored = await loadPublishedWorkspaceData(keyDocument);
    expect(restored.tournaments).toHaveLength(1);
    expect(restored.tournaments[0].tournament["owner-uid"]).toBe("lead-manager");
    expect(restored.tournaments[0].tournament["manager-uids"]).toEqual(["co-host-a", "co-host-b"]);
    expect(restored.tournaments[0].matches[0]["player-1-score"]).toBe(4);
    expect(restored.tournaments[0].matches[0]["player-2-score"]).toBe(1);
  });

  it.each([
    { "tournament-name": 12 },
    { "held-on": null },
    { "participant-ids": ["fixture", 2] },
    { "top-four": "fixture" },
    { "manager-uids": [2] },
  ])("一覧の行の型が不正ならv1・v2の復元前に停止する (%o)", async (changes) => {
    for (const version of [1, 2]) {
      const fetchMock = stubPublishedFiles({
        "/data/tournaments/index.json": {
          ...index, version, tournaments: [{
            ...index.tournaments[0],
            ...(version === 2 ? { "asset-path": "/data/tournaments/2026-11/sample.json" } : {}),
            ...changes,
          }],
        },
        "/data/rating-state.json": ratings,
      });
      const getKeys = vi.fn(async () => keyDocument);
      await expect(loadInitialPublishedWorkspaceData(getKeys)).rejects.toThrow("大会一覧の形式が不正");
      expect(getKeys).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(3);
    }
  });

  it("整数でない公開版を復元前に拒否する", async () => {
    stubPublishedFiles({
      "/data/tournaments/index.json": { ...index, version: 2, "publish-revision": "7", tournaments: [] },
      "/data/rating-state.json": ratings,
    });
    const getKeys = vi.fn(async () => keyDocument);
    await expect(loadInitialPublishedWorkspaceData(getKeys)).rejects.toThrow("大会一覧の形式が不正");
    expect(getKeys).not.toHaveBeenCalled();
  });

  it.each([
    { revision: "2" },
    { "held-on": "2026-10-11" },
    { "public-data": { ...tournament(), matches: [null], ratings: [] } },
    { "public-data": { ...tournament(), matches: [], ratings: [{ "player-id": "p1", rating: "1500", "rating-change": 0 }] } },
    { "private-data": { "key-id": "test-key", iv: 123, ciphertext: "{}" } },
  ])("v2の個別大会の形式が不正なら復号に進まない (%o)", async (changes) => {
    const assetPath = "/data/tournaments/2026-11/sample.json";
    vi.mocked(decryptJson).mockClear();
    stubPublishedFiles({
      "/data/tournaments/index.json": { ...index, version: 2, tournaments: [{ ...index.tournaments[0], "asset-path": assetPath }] },
      "/data/rating-state.json": ratings,
      [assetPath]: {
        version: 2, "tournament-id": "sample", "held-on": tournament()["held-on"], revision: 2,
        "public-data": { ...tournament(), matches: [], ratings: [] },
        "private-data": { "key-id": "test-key", iv: "test-iv", ciphertext: JSON.stringify({ results: {}, "bey-entries": {} }) },
        ...changes,
      },
    });
    await expect(loadPublishedWorkspaceData(keyDocument)).rejects.toThrow("公開データに不整合");
    expect(decryptJson).not.toHaveBeenCalled();
  });

  it("v2の不正な大会パスは通信する前に拒否する", async () => {
    // 外部URLをasset-pathに紛れ込ませてもデータを取りに行きません。
    const fetchMock = stubPublishedFiles({
      "/data/tournaments/index.json": {
        ...index,
        version: 2,
        tournaments: [{ ...index.tournaments[0], "asset-path": "https://invalid.example/data.json" }],
      },
      "/data/rating-state.json": ratings,
    });
    await expect(loadPublishedWorkspaceData(keyDocument))
      .rejects.toThrow("公開パスが不正");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

it("公開一覧が存在しない場合は通常の初期状態と明示復元の失敗を区別する", async () => {
  const revision = 7;
  const fetchMock = stubPublishedFiles({
    [PATHS.status]: { revision, "published-revision": revision, status: "published", "updated-at": "", "error-code": "" },
  });
  const getKeys = vi.fn(async () => keyDocument);
  await expect(loadInitialPublishedWorkspaceData(getKeys)).resolves.toEqual({ state: "empty" });
  await expect(loadPublishedWorkspaceData(keyDocument)).rejects.toThrow("復元できる公開大会データがありません。");
  await expect(loadConfirmedStaticWorkspace("https://fixture.invalid", "fixture-token", getKeys))
    .rejects.toThrow("確定公開版が一致しません。");
  expect(getKeys).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.map(([url]) => new URL(String(url), "https://fixture.invalid").pathname))
    .not.toContain(PATHS.editableTournaments);
});

it("確定版の空大会一覧は公開3ファイルと編集一覧を各1回読み、前後の版を照合する", async () => {
  const revision = 7;
  const fetchMock = stubPublishedFiles({
    [PATHS.status]: { revision, "published-revision": revision, status: "published", "updated-at": "", "error-code": "" },
    [PATHS.editableTournaments]: { revision, "tournament-ids": [] },
    "/data/tournaments/index.json": { version: 2, "publish-revision": revision, tournaments: [] },
    "/data/rating-state.json": ratings,
    "/data/notices.json": { version: 1, "generated-at": "", notices: [] },
  });
  const getKeys = vi.fn(async () => keyDocument);
  const result = await loadConfirmedStaticWorkspace("https://fixture.invalid", "fixture-token", getKeys);
  expect(result).toMatchObject({
    state: "ready",
    data: { "cloudflare-preview-revision": revision, "rating-state": ratings, tournaments: [] },
  });
  expect(getKeys).not.toHaveBeenCalled();
  const routes = fetchMock.mock.calls.map(([url]) => new URL(String(url), "https://fixture.invalid"));
  expect(routes[0].pathname).toBe(PATHS.status);
  expect(routes.at(-1)?.pathname).toBe(PATHS.status);
  expect(routes.find(url => url.pathname === PATHS.editableTournaments)?.search).toBe("?revision=7");
  expect(routes.map(url => url.pathname).sort()).toEqual([
    PATHS.status, PATHS.status, PATHS.editableTournaments,
    "/data/tournaments/index.json", "/data/rating-state.json", "/data/notices.json",
  ].sort());
});

it.each([[2, 6, 25], [1, undefined, 1]])(
  "確定版と一致しない一覧は詳細・復号鍵を読まずに停止する (一覧版 %s, 公開番号 %s)",
  async (version, indexRevision, count) => {
    const revision = 7;
    const tournaments = Array.from({ length: count }, (_, i) => ({
      ...index.tournaments[0],
      "tournament-id": "demo-" + i,
      ...(version === 2 ? { "asset-path": "/data/tournaments/2026-11/demo-" + i + ".json" } : {}),
    }));
    const fetchMock = stubPublishedFiles({
      [PATHS.status]: { revision, "published-revision": revision, status: "published", "updated-at": "", "error-code": "" },
      "/data/tournaments/index.json": { ...index, version, "publish-revision": indexRevision, tournaments },
      "/data/rating-state.json": ratings,
      "/data/notices.json": { version: 1, "generated-at": "", notices: [] },
    });
    const getKeys = vi.fn(async () => keyDocument);
    vi.mocked(decryptJson).mockClear();
    await expect(loadConfirmedStaticWorkspace("https://fixture.invalid", "fixture-token", getKeys))
      .rejects.toThrow("確定公開版が一致しません。");
    expect(getKeys).not.toHaveBeenCalled();
    expect(decryptJson).not.toHaveBeenCalled();
    const requests = fetchMock.mock.calls.map(([url]) => new URL(String(url), "https://fixture.invalid").pathname);
    expect(requests.sort()).toEqual([
      PATHS.status, "/data/tournaments/index.json", "/data/rating-state.json", "/data/notices.json",
    ].sort());
  },
);

it("一覧と原本を読み取った後に公開版が変わった場合は復元結果を返さない", async () => {
  const revision = 7;
  const status = { revision, "published-revision": revision, status: "published", "updated-at": "", "error-code": "" };
  const fetchMock = stubPublishedFiles({
    [PATHS.status]: { ...status, revision: revision + 1, "published-revision": revision + 1 },
    [PATHS.editableTournaments]: { revision, "tournament-ids": [] },
    "/data/tournaments/index.json": { version: 2, "publish-revision": revision, tournaments: [] },
    "/data/rating-state.json": ratings,
    "/data/notices.json": { version: 1, "generated-at": "", notices: [] },
  });
  fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => status });
  const getKeys = vi.fn(async () => keyDocument);
  await expect(loadConfirmedStaticWorkspace("https://fixture.invalid", "fixture-token", getKeys))
    .rejects.toThrow("公開データの反映待ちです。");
  expect(getKeys).not.toHaveBeenCalled();
  const requests = fetchMock.mock.calls.map(([url]) => new URL(String(url), "https://fixture.invalid").pathname);
  expect(requests).toHaveLength(6);
  expect(requests[0]).toBe(PATHS.status);
  expect(requests.slice(-2)).toEqual([PATHS.editableTournaments, PATHS.status]);
});

it("確定静的版だけは型でも公開番号・レートが必須になる", () => {
  type Confirmed = Awaited<ReturnType<typeof loadConfirmedStaticWorkspace>>;
  type Initial = Awaited<ReturnType<typeof loadInitialPublishedWorkspaceData>>;
  type LegacyReady = Extract<Initial, { state: "ready" }>;
  expectTypeOf<Confirmed["data"]["cloudflare-preview-revision"]>().toEqualTypeOf<number>();
  expectTypeOf<Confirmed["data"]["rating-state"]>().toEqualTypeOf<RatingStateDocument>();
  expectTypeOf<LegacyReady["data"]["cloudflare-preview-revision"]>().toEqualTypeOf<number | undefined>();
  expectTypeOf<Extract<Initial, { state: "empty" }>>().toEqualTypeOf<{ state: "empty" }>();
});

it("配信確認済みの新しい版と古い一覧が一時混在したら、読取だけをやり直す", async () => {
  const { readWhilePublicationReflects } = await import("@workspace/features/publish/publicationReflection");
  const revision = 8;
  const indexFile = "/data/tournaments/index.json";
  const data = {
    [PATHS.status]: { revision, "published-revision": revision, status: "published", "updated-at": "", "error-code": "" },
    [PATHS.editableTournaments]: { revision, "tournament-ids": [] },
    [indexFile]: { version: 2, "publish-revision": revision - 1, tournaments: [] },
    "/data/rating-state.json": ratings,
    "/data/notices.json": { version: 1, "generated-at": "", notices: [] },
  };
  const requests = stubPublishedFiles(data);
  const waiting = vi.fn(() => { data[indexFile]["publish-revision"] = revision; });
  const keys = vi.fn(async () => keyDocument);
  vi.useFakeTimers();
  try {
    const result = readWhilePublicationReflects(
      () => loadConfirmedStaticWorkspace("https://fixture.invalid", "fixture-token", keys), () => true, waiting,
    );
    await vi.advanceTimersByTimeAsync(350);
    await expect(result).resolves.toMatchObject({ data: { "cloudflare-preview-revision": revision } });
    expect(waiting).toHaveBeenCalledOnce();
    expect(keys).not.toHaveBeenCalled();
    const paths = requests.mock.calls.map(([url]) => new URL(String(url), "https://fixture.invalid").pathname);
    expect(paths.filter(path => path === indexFile)).toHaveLength(2);
    expect(paths.filter(path => path === PATHS.editableTournaments)).toHaveLength(1);
    expect(requests.mock.calls.every(([, options]) => options?.method === undefined || options.method === "GET")).toBe(true);
  } finally { vi.useRealTimers(); }
});

it("段階シードの空欄を含む配置を公開形式 v2 から復元し、不正な配置は拒否する", async () => {
  const ids = ["p1", "p2", "p3", "p4", "p5"];
  const slots = ["p1", null, null, null, "p2", "p5", "p3", "p4"];
  const source: TournamentRecord = {
    ...tournament(), "tournament-format": "tournament-only", "participant-ids": ids,
    "tournament-seed-player-ids": ids, "tournament-seed-slots": slots,
  };
  const monthly = await buildMonthlyTournamentData("2026-11", [{ tournament: source, matches: matches() }], keyDocument);
  const plaintext = JSON.parse(monthly["private-data"].ciphertext);
  const indexEntry = { ...index.tournaments[0], "participant-ids": ids, "asset-path": "/data/tournaments/2026-11/sample.json" };
  const asset = {
    version: 2, "tournament-id": "sample", "tournament-name": source["tournament-name"], "held-on": source["held-on"],
    revision: source.revision, "public-data": monthly.tournaments.sample,
    "private-data": { ...monthly["private-data"], ciphertext: JSON.stringify(plaintext.tournaments.sample) },
  };
  stubPublishedFiles({
    "/data/tournaments/index.json": { ...index, version: 2, "publish-revision": 9, tournaments: [indexEntry] },
    "/data/rating-state.json": ratings,
    [indexEntry["asset-path"]]: asset,
  });
  expect((await loadPublishedWorkspaceData(keyDocument)).tournaments[0].tournament["tournament-seed-slots"]).toEqual(slots);
  asset["public-data"]["tournament-seed-slots"] = [...slots.slice(1), "unknown"];
  await expect(loadPublishedWorkspaceData(keyDocument)).rejects.toThrow("の公開大会属性の形式が不正です。");
});
