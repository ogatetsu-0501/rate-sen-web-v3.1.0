import { describe, expect, it } from "vitest";
import { parseBattleAnalysisV2Archive } from "../battleAnalysisArchive";

/** 本番の秘密鍵は使用せず、暗号化ペイロードの外形だけ検査します。 */
const encrypted = {
  "key-id": "test-key",
  iv: "ZmFrZS1pdi1ub25jZQ==",
  ciphertext: "ZmFrZS1jaXBoZXJ0ZXh0",
};

describe("parseBattleAnalysisV2Archive", () => {
  it("投稿ごとの暗号化形式を読み込む", () => {
    const entries = parseBattleAnalysisV2Archive({
      version: 2,
      batches: {
        "batch-a": {
          "created-at": "2026-11-17T02:30:00Z",
          "private-data": encrypted,
        },
      },
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]["batch-id"]).toBe("batch-a");
    expect(entries[0]["private-data"]["key-id"]).toBe("test-key");
  });

  it("空のv2アーカイブも有効とする", () => {
    expect(parseBattleAnalysisV2Archive({ version: 2, batches: {} })).toEqual([]);
  });

  it("v1一括暗号化JSONはv2として扱わない", () => {
    expect(() => parseBattleAnalysisV2Archive({
      version: 1,
      "private-data": encrypted,
    })).toThrow(/v2/);
  });

  it("一部投稿の暗号文が欠ける場合、全体を失敗させる", () => {
    expect(() => parseBattleAnalysisV2Archive({
      version: 2,
      batches: {
        "batch-a": { "created-at": "2026-11-17T00:00:00Z", "private-data": encrypted },
        "batch-b": { "created-at": "2026-11-17T00:00:00Z", "private-data": { "key-id": "test-key" } },
      },
    })).toThrow(/破損/);
  });

  it("配列やnullをアーカイブとして受け入れない", () => {
    expect(() => parseBattleAnalysisV2Archive(null)).toThrow();
    expect(() => parseBattleAnalysisV2Archive({ version: 2, batches: [] })).toThrow();
  });
});
