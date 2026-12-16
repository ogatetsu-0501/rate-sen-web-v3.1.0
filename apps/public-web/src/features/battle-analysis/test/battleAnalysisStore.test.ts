import type { BattleSubmissionHttpOutcome, BattleSubmissionReceipt } from "@shared/types/battle-submission-api";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { encryptJson } from "@shared/crypto";
import type { BattleAnalysisBatch } from "../types";

const mocks = vi.hoisted(() => ({
  addDoc: vi.fn(), getDocs: vi.fn(), getDoc: vi.fn(), getIdToken: vi.fn(async () => "token"),
  getFirebaseClients: vi.fn(), getPublicFirebaseCore: vi.fn(), collection: vi.fn(),
}));
vi.mock("firebase/firestore", () => ({
  addDoc: mocks.addDoc, getDocs: mocks.getDocs, getDoc: mocks.getDoc,
  collection: mocks.collection, doc: vi.fn(),
}));
vi.mock("@public/lib/firebase", () => ({ getFirebaseClients: mocks.getFirebaseClients }));
vi.mock("@public/lib/firebase/coreClients", () => ({ getPublicFirebaseCore: mocks.getPublicFirebaseCore }));
const database = { projectId: "demo-synthetic" };
const user = { uid: "owner", getIdToken: mocks.getIdToken };
mocks.getFirebaseClients.mockReturnValue({ database, auth: { currentUser: user } });
mocks.getPublicFirebaseCore.mockReturnValue({ auth: { currentUser: user } });
const id = "00000000-0000-4000-8000-000000000001";
const batch: BattleAnalysisBatch = {
  version: 1, "batch-id": id, "owner-id": "owner",
  "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
  "right-bey": { parts: ["Bl-B", "Ra-B", "Bi-B"] },
  events: Array.from({ length: 50 }, () => ({ side: "left", finish: "spin" })),
  "created-at": "2026-11-26T00:00:00Z",
};

describe("Cloudflare版の静的対戦JSON", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("公開済みの空の対戦一覧は空配列で成功し、個別原本や旧一覧を取りに行かない", async () => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", "https://write.example.com");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_STATIC_BASE_URL", "https://static.example.com");
    const { loadBattleAnalysisBatches } = await import("../battleAnalysisStore");
    const fetchMock = vi.fn(async () => Response.json({ version: 1, batches: [] }));
    vi.stubGlobal("fetch", fetchMock);

    mocks.getDoc.mockResolvedValueOnce({ exists: () => true, data: () => ({ keys: {} }) });
    const result = await loadBattleAnalysisBatches();
    expectTypeOf(result).toEqualTypeOf<BattleAnalysisBatch[]>();
    expect(result).toStrictEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mocks.getDoc).toHaveBeenCalledTimes(1);
    expect(mocks.getDocs).not.toHaveBeenCalled();
    expect(mocks.addDoc).not.toHaveBeenCalled();
  });

  it("静的JSONを取得・復号し、投稿APIとFirestore投稿一覧を読まない", async () => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", "https://write.example.com");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_STATIC_BASE_URL", "https://static.example.com");
    const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(17)));
    const encrypted = await encryptJson(batch, "test", key);
    mocks.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ keys: { test: key } }) });
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ version: 1, batches: [{ "batch-id": id, "asset-path": "/data/battle-analysis/2026-11/" + id + ".json" }] }))
      .mockResolvedValueOnce(Response.json({ version: 1, "private-data": encrypted }));
    vi.stubGlobal("fetch", fetchMock);
    const { loadBattleAnalysisBatches } = await import("../battleAnalysisStore");
    await expect(loadBattleAnalysisBatches()).resolves.toEqual([batch]);
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
      "https://static.example.com/data/battle-analysis/index.json",
      "https://static.example.com/data/battle-analysis/2026-11/" + id + ".json",
    ]);
    expect(mocks.getDocs).not.toHaveBeenCalled();
    expect(mocks.getIdToken).not.toHaveBeenCalled();
  });

  const entry = { "batch-id": id, "asset-path": "/data/battle-analysis/2026-11/" + id + ".json" };
  it.each([
    null,
    { version: 1, batches: [null] },
    { version: 2, batches: [] },
    { version: 1, batches: [entry, entry] },
  ])(
    "静的一覧の形が不正なら鍵・個別JSONを取得しない (%#)", async body => {
      vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", "https://write.example.com");
      vi.stubEnv("VITE_BATTLE_ANALYSIS_STATIC_BASE_URL", "https://static.example.com");
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(body));
      vi.stubGlobal("fetch", fetchMock);
      const { loadBattleAnalysisBatches } = await import("../battleAnalysisStore");
      await expect(loadBattleAnalysisBatches()).rejects.toThrow("詳細対戦一覧の形式が不正");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(mocks.getDoc).not.toHaveBeenCalled();
      expect(mocks.getDocs).not.toHaveBeenCalled();
    },
  );

  it("個別JSONの暗号化容器が不正なら復号エラーではなく形式エラーにする", async () => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", "https://write.example.com");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_STATIC_BASE_URL", "https://static.example.com");
    const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(17)));
    mocks.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ keys: { test: key } }) });
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ version: 1, batches: [{ "batch-id": id, "asset-path": "/data/battle-analysis/2026-11/" + id + ".json" }] }))
      .mockResolvedValueOnce(Response.json({ version: 1, "private-data": { "key-id": "test", iv: 12, ciphertext: "" } }));
    vi.stubGlobal("fetch", fetchMock);
    const { loadBattleAnalysisBatches } = await import("../battleAnalysisStore");
    await expect(loadBattleAnalysisBatches()).rejects.toThrow("JSONの形式が不正");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(mocks.getDocs).not.toHaveBeenCalled();
  });

  it.each([true, false])("詳細対戦の復号が失敗した場合は固定案内を出す（個別配信=%s）", async (current) => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", current ? "https://write.example.com" : "");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_STATIC_BASE_URL", "https://static.example.com");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_DATA_BASE_URL", "https://archive.example.com");
    const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(17)));
    const otherKey = btoa(String.fromCharCode(...new Uint8Array(32).fill(18)));
    const encrypted = await encryptJson(current ? batch : { batches: [batch] }, "test", key);
    mocks.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ keys: { test: otherKey } }) });
    mocks.getDocs.mockResolvedValue({ docs: [] });
    const fetchMock = vi.fn<typeof fetch>();
    if (current) fetchMock.mockResolvedValueOnce(Response.json({ version: 1, batches: [entry] }));
    fetchMock.mockResolvedValueOnce(Response.json({ version: 1, "private-data": encrypted }));
    vi.stubGlobal("fetch", fetchMock);
    const { loadBattleAnalysisBatches } = await import("../battleAnalysisStore");
    await expect(loadBattleAnalysisBatches()).rejects
      .toThrow("詳細対戦分析の保存データを開けませんでした。公開情報を再読み込みしてください。");
    expect(fetchMock).toHaveBeenCalledTimes(current ? 2 : 1);
    expect(mocks.getDocs).toHaveBeenCalledTimes(current ? 0 : 1);
    expect(mocks.addDoc).not.toHaveBeenCalled();
  });

  it.each(["network", "body", "key"])("詳細対戦の読み取り障害を固定案内にする (%s)", async stage => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", "https://write.example.com");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_STATIC_BASE_URL", "https://static.example.com");
    const error = new Error("synthetic dependency failure");
    const fetchMock = vi.fn<typeof fetch>();
    if (stage === "network") fetchMock.mockRejectedValueOnce(error);
    else {
      const response = Response.json({ version: 1, batches: [] });
      if (stage === "body") vi.spyOn(response, "json").mockRejectedValueOnce(error);
      fetchMock.mockResolvedValueOnce(response);
    }
    vi.stubGlobal("fetch", fetchMock);
    if (stage === "key") mocks.getDoc.mockRejectedValueOnce(error);
    const { loadBattleAnalysisBatches } = await import("../battleAnalysisStore");
    await expect(loadBattleAnalysisBatches()).rejects.toThrow(stage === "key"
      ? "詳細対戦分析の復号鍵を取得できません。再読み込みしてください。"
      : "詳細対戦一覧のJSONを取得できません。");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mocks.getDoc).toHaveBeenCalledTimes(stage === "key" ? 1 : 0);
    expect(mocks.addDoc).not.toHaveBeenCalled();
  });

  it("旧アーカイブでは404だけを未公開として扱い、既存のFirestore一覧を読む", async () => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", "");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_DATA_BASE_URL", "https://archive.example.com");
    mocks.getDocs.mockResolvedValue({ docs: [{ id, data: () => batch }] });
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const { loadBattleAnalysisBatches } = await import("../battleAnalysisStore");
    await expect(loadBattleAnalysisBatches()).resolves.toEqual([batch]);
    await expect(loadBattleAnalysisBatches()).rejects.toThrow("503");
    expect(mocks.getDoc).not.toHaveBeenCalled();
  });

  it("旧アーカイブも文書形式を検証し、正常なv1は従来どおり復号する", async () => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", "");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_DATA_BASE_URL", "https://archive.example.com");
    const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(17)));
    const encrypted = await encryptJson({ batches: [batch] }, "test", key);
    mocks.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ keys: { test: key } }) });
    mocks.getDocs.mockResolvedValue({ docs: [] });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(null))
      .mockResolvedValueOnce(Response.json({ version: 1, "private-data": encrypted })));
    const { loadBattleAnalysisBatches } = await import("../battleAnalysisStore");
    await expect(loadBattleAnalysisBatches()).rejects.toThrow("JSONの形式が不正");
    expect(mocks.getDoc).not.toHaveBeenCalled();
    await expect(loadBattleAnalysisBatches()).resolves.toEqual([batch]);
  });

  it("壊れた行だけ除外して旧アーカイブの正常行を維持し、一部失敗を通知する", async () => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", "");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_DATA_BASE_URL", "https://archive.example.com");
    const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(17)));
    const legacy = { ...batch, "batch-id": undefined };
    const encrypted = await encryptJson({ batches: [legacy, { ...batch, events: [] }] }, "test", key);
    mocks.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ keys: { test: key } }) });
    mocks.getDocs.mockResolvedValue({ docs: [{ id, data: () => batch }] });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>()
      .mockResolvedValue(Response.json({ version: 1, "private-data": encrypted })));
    const notify = vi.fn();
    const { loadBattleAnalysisBatches } = await import("../battleAnalysisStore");
    const records = await loadBattleAnalysisBatches(notify);
    expect(records).toHaveLength(2);
    expect(records[1]).toEqual(batch);
    expect(records[0]?.["batch-id"]).toBeUndefined();
    expect(records[0]?.events).toEqual(batch.events);
    expect(notify).toHaveBeenCalledExactlyOnceWith();
  });

  it.each([
    { label: "詳細対戦一覧", path: "index", body: false },
    { label: "詳細対戦一覧", path: "index", body: true },
    { label: "詳細対戦投稿", path: "item", body: false },
    { label: "詳細対戦投稿", path: "item", body: true },
    { label: "詳細対戦アーカイブ", path: "archive", body: true },
  ])("$label の待ち時間を制限する (本文待ち: $body)", async ({ label, path, body }) => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", path === "archive" ? "" : "https://write.example.com");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_STATIC_BASE_URL", "https://static.example.com");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_DATA_BASE_URL", "https://archive.example.com");
    mocks.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ keys: {} }) });
    mocks.getDocs.mockResolvedValue({ docs: [] });
    const { loadBattleAnalysisBatches } = await import("../battleAnalysisStore");
    vi.useFakeTimers();
    let seenSignal: AbortSignal | null | undefined;
    let abortedAfter: number | undefined;
    const fetchMock = vi.fn<typeof fetch>();
    if (path === "item") {
      fetchMock.mockResolvedValueOnce(Response.json({
        version: 1,
        batches: [{ "batch-id": id, "asset-path": "/data/battle-analysis/2026-11/" + id + ".json" }],
      }));
    }
    fetchMock.mockImplementationOnce((_url, options) => {
      const signal = options?.signal;
      seenSignal = signal;
      const startedAt = Date.now();
      signal?.addEventListener("abort", () => { abortedAfter = Date.now() - startedAt; }, { once: true });
      function waitForAbort<T>(): Promise<T> {
        return new Promise((_resolve, reject) => {
          // 未対応の実装もテスト内で終了させる。
          const fallback = setTimeout(() => reject(new Error("期限シグナルがありません")), 30_001);
          signal?.addEventListener("abort", () => {
            clearTimeout(fallback);
            reject(new DOMException("aborted", "AbortError"));
          }, { once: true });
        });
      }
      if (!body) return waitForAbort<Response>();
      const response = Response.json(null);
      vi.spyOn(response, "json").mockImplementation(() => waitForAbort<unknown>());
      return Promise.resolve(response);
    });
    vi.stubGlobal("fetch", fetchMock);
    const whenFinished = loadBattleAnalysisBatches().catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(seenSignal?.aborted).not.toBe(true);
    await vi.advanceTimersByTimeAsync(2);
    expect(await whenFinished).toEqual(new Error(`${label}の読み込みがタイムアウトしました。再試行してください。`));
    expect(seenSignal?.aborted).toBe(true);
    expect(abortedAfter).toBe(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(path === "item" ? 2 : 1);
    expect(mocks.getDoc).toHaveBeenCalledTimes(path === "item" ? 1 : 0);
    expect(mocks.getIdToken).not.toHaveBeenCalled();
    expect(mocks.addDoc).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);

    if (path === "index") {
      fetchMock.mockResolvedValueOnce(Response.json({ version: 1, batches: [] }));
      await expect(loadBattleAnalysisBatches()).resolves.toEqual([]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it("旧版の投稿では従来のFirestoreコレクションを使い文書IDを返す", async () => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", "");
    const fakeCollection = {};
    mocks.collection.mockReturnValue(fakeCollection);
    mocks.addDoc.mockResolvedValue({ id });
    const { submitBattleAnalysisBatch } = await import("../battleAnalysisStore");
    const input = { ...batch };
    delete input["batch-id"];
    await expect(submitBattleAnalysisBatch(input)).resolves.toEqual(batch);
    expect(mocks.getFirebaseClients).toHaveBeenCalledOnce();
    expect(mocks.collection).toHaveBeenCalledExactlyOnceWith(database, "battle-analysis-batches");
    expect(mocks.addDoc).toHaveBeenCalledExactlyOnceWith(fakeCollection, input);
    expect(mocks.getPublicFirebaseCore).not.toHaveBeenCalled();
  });

  it.each([201, 200] as const)("投稿成功 %s はラッパーなしの記録を返す", async (status) => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", "https://write.example.com");
    const uuid = vi.spyOn(crypto, "randomUUID").mockReturnValue(id);
    const receipt = {
      ...batch,
      "batch-id": id,
    } satisfies BattleSubmissionReceipt;
    const outcome = { status, body: receipt } satisfies BattleSubmissionHttpOutcome;
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(outcome.body, { status: outcome.status }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { submitBattleAnalysisBatch } = await import("../battleAnalysisStore");
      await expect(submitBattleAnalysisBatch(batch)).resolves.toEqual(receipt);
      expect(fetchMock).toHaveBeenCalledOnce();
    } finally {
      uuid.mockRestore();
    }
  });

  it.each([
    { label: "通信切断", respond: async () => { throw new Error("connection lost"); }, reason: "connection lost" },
    { label: "成功時の空本文", respond: async () => new Response("", { status: 201 }), reason: "詳細対戦投稿の応答が不正です。" },
    { label: "成功時の不完全なJSON", respond: async () => new Response("{", { status: 201 }), reason: "詳細対戦投稿の応答が不正です。" },
  ])("$label の後も同一ID・時刻で手動再送し、Firestoreに書き込まない", async ({ respond, reason }) => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", "https://write.example.com");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_STATIC_BASE_URL", "https://static.example.com");
    const fetchMock = vi.fn<typeof fetch>()
      .mockImplementationOnce(respond)
      .mockImplementationOnce(async (_url, options) => Response.json(JSON.parse(String(options?.body)), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const { submitBattleAnalysisBatch } = await import("../battleAnalysisStore");
    const input = { ...batch };
    delete input["batch-id"];
    await expect(submitBattleAnalysisBatch(input)).rejects.toThrow(reason);
    expect(fetchMock).toHaveBeenCalledOnce();
    const key = "beyrate-analysis-pending-v1:" + input["owner-id"];
    const pending = JSON.parse(localStorage.getItem(key) ?? "null");
    expect(pending).toMatchObject({ id: expect.any(String), createdAt: input["created-at"] });
    const result = await submitBattleAnalysisBatch({ ...input, "created-at": "2026-11-26T01:00:00Z" });
    expect(result["batch-id"]).toBeTruthy();
    expect(result["batch-id"]).toBe(pending.id);
    expect(result["created-at"]).toBe(input["created-at"]);
    expect(localStorage.getItem(key)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(fetchMock.mock.calls[0]?.[1]?.body);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://write.example.com/api/preview/static/battle-analysis/batches");
    expect(mocks.getIdToken).toHaveBeenCalledTimes(2);
    expect(mocks.getFirebaseClients).not.toHaveBeenCalled();
    expect(mocks.addDoc).not.toHaveBeenCalled();
  });
});
