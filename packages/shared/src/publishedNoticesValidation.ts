import type { NoticesData } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** 公開・管理の両方で同じお知らせ文書を検証します。 */
export function isPublishedNotices(value: unknown): value is NoticesData {
  return isRecord(value) && typeof value.version === "number" && Number.isSafeInteger(value.version)
    && typeof value["generated-at"] === "string"
    && Array.isArray(value.notices) && value.notices.every(notice => isRecord(notice)
      && ["notice-id", "published-on", "title", "url", "created-at", "updated-at"]
        .every(key => typeof notice[key] === "string"));
}
