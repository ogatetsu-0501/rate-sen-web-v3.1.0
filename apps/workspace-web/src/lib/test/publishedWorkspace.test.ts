import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  MatchRecord,
  MonthlyTournamentData,
  PrivateDataKeyDocument,
  PublicTournamentIndexData,
  RatingStateDocument,
  TournamentRecord,
} from "@shared/types";
import { buildMonthlyTournamentData } from "@core/static-data";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import {
  loadInitialPublishedWorkspaceData,
  loadPublishedWorkspaceData,
} from "../publishedWorkspace";

// 月別JSONの暗号化・復号だけを模擬し、保存と復元のフィールド対応をテストします。
vi.mock("@shared/crypto", () => ({
  encryptJson: async (value: unknown, keyId: string) => ({
    "key-id": keyId,
    iv: "test-iv",
    ciphertext: JSON.stringify(value),
  }),
  decryptJson: async (payload: { ciphertext: string }) => JSON.parse(payload.ciphertext) as unknown,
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
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const path = new URL(String(input), "https://test.invalid").pathname;
    const value = files[path];
    if (!value) {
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
