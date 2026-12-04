import { afterEach, describe, expect, it, vi } from "vitest";
import { encryptJson } from "@shared/crypto";
import type { BattleAnalysisBatch } from "../types";

const mocks = vi.hoisted(() => ({
  addDoc: vi.fn(), getDocs: vi.fn(), getDoc: vi.fn(), getIdToken: vi.fn(async () => "token"),
}));
vi.mock("firebase/firestore", () => ({
  addDoc: mocks.addDoc, getDocs: mocks.getDocs, getDoc: mocks.getDoc,
  collection: vi.fn(), doc: vi.fn(),
}));
vi.mock("@public/lib/firebase", () => ({
  getFirebaseClients: () => ({ database: {}, auth: { currentUser: { uid: "owner", getIdToken: mocks.getIdToken } } }),
}));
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
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.clearAllMocks();
    localStorage.clear();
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

  it("投稿応答の喪失後も同一ID・時刻で再送し、Firestoreに書き込まない", async () => {
    vi.stubEnv("VITE_BATTLE_ANALYSIS_API_BASE_URL", "https://write.example.com");
    vi.stubEnv("VITE_BATTLE_ANALYSIS_STATIC_BASE_URL", "https://static.example.com");
    const fetchMock = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new Error("connection lost"))
      .mockImplementationOnce(async (_url, options) => Response.json(JSON.parse(String(options?.body)), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const { submitBattleAnalysisBatch } = await import("../battleAnalysisStore");
    const { "batch-id": oldId, ...input } = batch;
    await expect(submitBattleAnalysisBatch(input)).rejects.toThrow("connection lost");
    const result = await submitBattleAnalysisBatch({ ...input, "created-at": "2026-11-26T01:00:00Z" });
    expect(result["batch-id"]).toBeTruthy();
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(fetchMock.mock.calls[0]?.[1]?.body);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://write.example.com/api/preview/static/battle-analysis/batches");
    expect(mocks.addDoc).not.toHaveBeenCalled();
  });
});
