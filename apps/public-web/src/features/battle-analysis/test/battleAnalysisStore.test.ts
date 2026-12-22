import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BattleAnalysisArchiveCache, BattleAnalysisBatch } from "../types";
import {
  clearBattleAnalysisKeyCache,
  loadBattleAnalysisBatches,
  retryBattleAnalysisLocalSubmissions,
  submitBattleAnalysisBatch,
} from "../battleAnalysisStore";

const mocks = vi.hoisted(() => ({
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  readCache: vi.fn(),
  saveCache: vi.fn(),
  loadSubmissions: vi.fn(),
  saveSubmission: vi.fn(),
  markUploaded: vi.fn(),
  removePublished: vi.fn(),
  decryptJson: vi.fn(),
}));

/** Firestoreの読み取りは復号鍵の文書1件だけ、という構成をテストします。 */
vi.mock("firebase/firestore", () => ({
  doc: vi.fn((_database, collectionName: string, id: string) => ({ collectionName, id })),
  getDoc: mocks.getDoc,
  setDoc: mocks.setDoc,
}));

vi.mock("@public/lib/firebase", () => ({
  getFirebaseClients: () => ({ auth: { currentUser: { uid: "viewer" } }, database: {} }),
}));

vi.mock("@shared/crypto", () => ({ decryptJson: mocks.decryptJson }));

vi.mock("../battleAnalysisCache", () => ({
  readBattleAnalysisArchiveCache: mocks.readCache,
  saveBattleAnalysisArchiveCache: mocks.saveCache,
  loadBattleAnalysisLocalSubmissions: mocks.loadSubmissions,
  saveBattleAnalysisLocalSubmission: mocks.saveSubmission,
  markBattleAnalysisLocalSubmissionUploaded: mocks.markUploaded,
  removePublishedBattleAnalysisLocalSubmissions: mocks.removePublished,
}));

const ARCHIVE_URL = "https://analysis.example/data/battle-analysis/batches.json";
const archive: BattleAnalysisArchiveCache["archive"] = {
  version: 1,
  "private-data": { "key-id": "private-v1", iv: "AQ==", ciphertext: "AQ==" },
};

const batch: BattleAnalysisBatch = {
  version: 1,
  "batch-id": "fixed-id",
  "owner-id": "viewer",
  "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
  "right-bey": { parts: ["Bl-B", "Ra-B", "Bi-B"] },
  events: Array.from({ length: 50 }, () => ({ side: "left" as const, finish: "spin" as const })),
  "created-at": "2026-11-16T00:00:00.000Z",
};

/** 元のFirestore投稿とR2公開JSONの内容をモックしてキャッシュの判定を検証します。 */
describe("battleAnalysisStore", () => {
  let cached: BattleAnalysisArchiveCache | undefined;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    // 配信先はテスト専用のURLへ固定し、本番Workerにはアクセスしません。
    vi.stubEnv("VITE_BATTLE_ANALYSIS_DATA_BASE_URL", "https://analysis.example");
    clearBattleAnalysisKeyCache();
    cached = undefined;
    mocks.getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ keys: { "private-v1": "test-key" } }),
    });
    mocks.decryptJson.mockResolvedValue({ batches: [batch] });
    mocks.readCache.mockImplementation(async () => cached);
    mocks.saveCache.mockImplementation(async (url: string, value: typeof archive, cachedAt: number) => {
      cached = { key: url, "source-url": url, "cached-at": cachedAt, archive: value };
    });
    mocks.loadSubmissions.mockResolvedValue([]);
    mocks.saveSubmission.mockResolvedValue(undefined);
    mocks.markUploaded.mockResolvedValue(undefined);
    mocks.removePublished.mockResolvedValue(undefined);
    mocks.setDoc.mockResolvedValue(undefined);
  });

  it("10分以内のJSONは端末内から表示し、R2には再アクセスしない", async () => {
    cached = { key: ARCHIVE_URL, "source-url": ARCHIVE_URL, "cached-at": Date.now(), archive };
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const loaded = await loadBattleAnalysisBatches();

    expect(loaded.batches).toHaveLength(1);
    expect(loaded["is-fresh"]).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.getDoc).toHaveBeenCalledTimes(1);
  });

  it("10分を過ぎたらR2のJSONを更新して保存する", async () => {
    cached = {
      key: ARCHIVE_URL, "source-url": ARCHIVE_URL,
      "cached-at": Date.now() - 11 * 60_000, archive,
    };
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => archive }));
    vi.stubGlobal("fetch", fetchMock);

    const loaded = await loadBattleAnalysisBatches();

    expect(loaded["is-fresh"]).toBe(true);
    expect(mocks.saveCache).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(ARCHIVE_URL, { cache: "no-store" });
  });

  it("手動更新は10分以内でもR2にアクセスする", async () => {
    cached = { key: ARCHIVE_URL, "source-url": ARCHIVE_URL, "cached-at": Date.now(), archive };
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => archive }));
    vi.stubGlobal("fetch", fetchMock);

    await loadBattleAnalysisBatches(true);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("R2の取得失敗時は古いキャッシュを消さずに警告を返す", async () => {
    cached = {
      key: ARCHIVE_URL, "source-url": ARCHIVE_URL,
      "cached-at": Date.now() - 11 * 60_000, archive,
    };
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("通信に失敗しました"); }));

    const loaded = await loadBattleAnalysisBatches();

    expect(loaded.batches).toHaveLength(1);
    expect(loaded["refresh-error"]).toContain("通信に失敗しました");
    expect(mocks.saveCache).not.toHaveBeenCalled();
  });

  it("同じ投稿IDの公開済みデータと端末内データは二重計上しない", async () => {
    cached = { key: ARCHIVE_URL, "source-url": ARCHIVE_URL, "cached-at": Date.now(), archive };
    mocks.loadSubmissions.mockResolvedValue([{ "batch-id": "fixed-id", batch, "is-uploaded": true }]);

    const loaded = await loadBattleAnalysisBatches();

    expect(loaded.batches).toHaveLength(1);
    expect(mocks.removePublished).toHaveBeenCalledWith("viewer", new Set(["fixed-id"]));
  });

  it("送信前に端末へ保存し、失敗時は同じIDで再送する", async () => {
    mocks.setDoc.mockRejectedValueOnce(new Error("通信切断"));
    await expect(submitBattleAnalysisBatch(batch)).rejects.toThrow("通信切断");

    expect(mocks.saveSubmission).toHaveBeenCalledWith(batch, false);
    expect(mocks.markUploaded).not.toHaveBeenCalled();
    mocks.loadSubmissions.mockResolvedValue([{ "batch-id": "fixed-id", batch, "is-uploaded": false }]);

    const uploaded = await retryBattleAnalysisLocalSubmissions("viewer");

    expect(uploaded).toEqual([batch]);
    expect(mocks.setDoc).toHaveBeenCalledTimes(2);
    expect(mocks.markUploaded).toHaveBeenCalledWith(batch);
  });
});
