import { withReadDeadline } from "@shared/readDeadline";
import { isPublishedParts } from "@shared/publishedPartsValidation";
import { fetchPublishedDataResponse, fetchRequiredPublishedJson, readPublishedJson } from "@shared/publishedDataFetch";
import { createInitialPartsData } from "@core/parts";
import { currentTimestamp } from "@shared/date";
import type { PartsData } from "@shared/types";

const PARTS_DRAFT_KEY = "rate-sen-parts-draft-v1";
const PARTS_DIRTY_KEY = "rate-sen-parts-dirty-v1";

function isPartsData(value: unknown): value is PartsData {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<PartsData>;
  return Array.isArray(candidate.categories) && Array.isArray(candidate.parts);
}


function normalizePartsData(value: PartsData): PartsData {
  const largestByType = new Map<string, number>();
  for (const part of value.parts) {
    const numericId = Number.parseInt(part["part-name-id"], 10);
    if (Number.isNaN(numericId)) {
      continue;
    }
    largestByType.set(
      part["type-id"],
      Math.max(largestByType.get(part["type-id"]) ?? 0, numericId),
    );
  }
  return {
    ...value,
    categories: value.categories.map((category) => ({
      ...category,
      "next-part-number": Math.max(
        category["next-part-number"] ?? 1,
        (largestByType.get(category["type-id"]) ?? 0) + 1,
      ),
    })),
  };
}

/**
 * ローカル下書きがあればそちらを優先します。
 * 端末の保存値が破損していた場合、勝手に削除・初期化せず読込を止めます。
 * 公開データ404を初期データとして許可するのは、初回利用を確認できた場合のみです。
 */
export async function loadPartsDraft(allowMissingPublished = false): Promise<PartsData> {
  const localValue = localStorage.getItem(PARTS_DRAFT_KEY);
  if (localValue) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(localValue);
    } catch {
      throw new Error("端末内パーツ下書きのJSONが破損しています。保存内容は変更していません。");
    }
    if (!isPartsData(parsed)) {
      throw new Error("端末内パーツ下書きの形式が不正です。保存内容は変更していません。");
    }
    return normalizePartsData(parsed);
  }

  // 期限後に応答が届いても端末へ書き込まないよう、期限内は読取だけにします。
  const result = await withReadDeadline("パーツマスター", async signal => {
    const response = await fetchPublishedDataResponse(import.meta.env.VITE_DATA_SITE_BASE_URL, "/data/parts.json", signal);
    if (response.status === 404 && allowMissingPublished) return { missing: true } as const;
    const parsed = await readPublishedJson(response, status => `パーツマスターを読み込めませんでした (${status})。再読み込みしてください。`);
    return { missing: false, parsed } as const;
  });
  if (result.missing) {
    // 公開データが存在しない初回セットアップだけ初期値を作ります。
    const initial = createInitialPartsData(currentTimestamp());
    localStorage.setItem(PARTS_DRAFT_KEY, JSON.stringify(initial));
    localStorage.setItem(PARTS_DIRTY_KEY, "true");
    return initial;
  }
  const { parsed } = result;
  if (!isPublishedParts(parsed)) {
    throw new Error("公開パーツマスターの形式が不正です。");
  }
  const normalized = normalizePartsData(parsed);
  localStorage.setItem(PARTS_DRAFT_KEY, JSON.stringify(normalized));
  localStorage.setItem(PARTS_DIRTY_KEY, "false");
  return normalized;
}

/** 管理画面の「変更を保存」で端末下書きへ保存します。公開とは分離します。 */
export function savePartsDraft(partsData: PartsData, updatedAt = currentTimestamp()): PartsData {
  const updated: PartsData = { ...partsData, "updated-at": updatedAt };
  localStorage.setItem(PARTS_DRAFT_KEY, JSON.stringify(updated));
  localStorage.setItem(PARTS_DIRTY_KEY, "true");
  return updated;
}


/** 公開中のparts.jsonだけをキャッシュ無しで取得します。端末復旧時に使用します。 */
export async function loadPublishedPartsData(): Promise<PartsData> {
  const parsed = await withReadDeadline("公開済みパーツデータ", signal =>
    fetchRequiredPublishedJson(import.meta.env.VITE_DATA_SITE_BASE_URL, "/data/parts.json", "公開済みパーツデータ", signal));
  if (!isPublishedParts(parsed)) {
    throw new Error("公開済みパーツデータの形式が不正です。");
  }
  return normalizePartsData(parsed);
}

/** 公開済みパーツデータで端末下書きを置き換え、未公開変更なしの状態にします。 */
export function replacePartsDraftFromPublished(partsData: PartsData): void {
  localStorage.setItem(PARTS_DRAFT_KEY, JSON.stringify(partsData));
  localStorage.setItem(PARTS_DIRTY_KEY, "false");
}

export function isPartsDraftDirty(): boolean {
  return localStorage.getItem(PARTS_DIRTY_KEY) === "true";
}

export function markPartsDraftPublished(): void {
  localStorage.setItem(PARTS_DIRTY_KEY, "false");
}
