import type { EncryptedPayload } from "@shared/types";

/** 移行済み投稿v2では、投稿の内容だけを独立して暗号化します。 */
export interface BattleAnalysisV2Entry {
  "batch-id": string;
  "created-at": string;
  "private-data": EncryptedPayload;
}

/**
 * 投稿IDと作成日時だけを平文に残したv2 JSONを検証します。
 * 破損した投稿を黙って除外せず、全件取得を中断します。
 */
export function parseBattleAnalysisV2Archive(value: unknown): BattleAnalysisV2Entry[] {
  const archive = value as Record<string, unknown> | null;
  const batches = archive?.batches;
  const isValidArchive = !!archive
    && !Array.isArray(archive)
    && archive.version === 2
    && !!batches
    && typeof batches === "object"
    && !Array.isArray(batches);

  if (!isValidArchive) {
    throw new Error("詳細対戦分析v2のJSON形式が不正です。");
  }

  const entries: BattleAnalysisV2Entry[] = [];
  for (const [batchId, entry] of Object.entries(batches)) {
    const item = entry as Record<string, unknown> | null;
    const payload = item?.["private-data"] as Record<string, unknown> | null;
    const isValidEntry = !!batchId
      && !!item
      && !Array.isArray(item)
      && typeof item["created-at"] === "string"
      && !!item["created-at"]
      && !!payload
      && !Array.isArray(payload)
      && typeof payload["key-id"] === "string"
      && !!payload["key-id"]
      && typeof payload.iv === "string"
      && !!payload.iv
      && typeof payload.ciphertext === "string"
      && !!payload.ciphertext;

    if (!isValidEntry) {
      throw new Error("詳細対戦分析v2に破損した投稿があります。");
    }

    entries.push({
      "batch-id": batchId,
      "created-at": item["created-at"] as string,
      "private-data": payload as unknown as EncryptedPayload,
    });
  }

  return entries;
}
