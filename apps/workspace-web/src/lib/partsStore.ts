import { createInitialPartsData } from "@core/parts";
import { currentTimestamp } from "@shared/date";
import type { PartsData } from "@shared/types";

const PARTS_DRAFT_KEY = "rate-sen-parts-draft-v1";
const PARTS_DIRTY_KEY = "rate-sen-parts-dirty-v1";

function dataSiteBaseUrl(): string {
  return (import.meta.env.VITE_DATA_SITE_BASE_URL ?? "").replace(/\/$/, "");
}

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

/** 保存途中のローカル下書きを優先し、なければ公開parts.jsonを読み込みます。 */
export async function loadPartsDraft(): Promise<PartsData> {
  const localValue = localStorage.getItem(PARTS_DRAFT_KEY);
  if (localValue) {
    try {
      const parsed: unknown = JSON.parse(localValue);
      if (isPartsData(parsed)) {
        return normalizePartsData(parsed);
      }
    } catch {
      localStorage.removeItem(PARTS_DRAFT_KEY);
    }
  }

  try {
    const response = await fetch(`${dataSiteBaseUrl()}/data/parts.json`, { cache: "no-store" });
    if (response.ok) {
      const parsed: unknown = await response.json();
      if (isPartsData(parsed)) {
        localStorage.setItem(PARTS_DRAFT_KEY, JSON.stringify(parsed));
        localStorage.setItem(PARTS_DIRTY_KEY, "false");
        return normalizePartsData(parsed);
      }
    }
  } catch {
    // 初回セットアップやローカル開発ではデータ用Hostingがまだ無いので初期値へ進みます。
  }

  const initial = createInitialPartsData(currentTimestamp());
  localStorage.setItem(PARTS_DRAFT_KEY, JSON.stringify(initial));
  localStorage.setItem(PARTS_DIRTY_KEY, "true");
  return initial;
}

/** 管理画面の「変更を保存」で端末下書きへ保存します。公開とは分離します。 */
export function savePartsDraft(partsData: PartsData): PartsData {
  const updated: PartsData = { ...partsData, "updated-at": currentTimestamp() };
  localStorage.setItem(PARTS_DRAFT_KEY, JSON.stringify(updated));
  localStorage.setItem(PARTS_DIRTY_KEY, "true");
  return updated;
}


/** 公開中のparts.jsonだけをキャッシュ無しで取得します。端末復旧時に使用します。 */
export async function loadPublishedPartsData(): Promise<PartsData> {
  const response = await fetch(`${dataSiteBaseUrl()}/data/parts.json`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`公開済みパーツデータを取得できませんでした (${response.status})。`);
  }
  const parsed: unknown = await response.json();
  if (!isPartsData(parsed)) {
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
