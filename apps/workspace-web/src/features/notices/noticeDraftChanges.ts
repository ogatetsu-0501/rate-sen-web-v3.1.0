import { sortNotices } from "@shared/notices";
import type { NoticeEntry } from "@shared/types";
import type { NoticeDraftInput } from "./types";

/** 編集時に登録日と識別子を維持します。 */
export function buildWorkspaceNotice(input: NoticeDraftInput, notices: NoticeEntry[], timestamp: string): NoticeEntry {
  const existing = notices.find(notice => notice["notice-id"] === input["notice-id"]);
  const notice: NoticeEntry = {
    "notice-id": existing?.["notice-id"] || input["notice-id"] || `notice-${crypto.randomUUID()}`,
    "published-on": input["published-on"], title: input.title, url: input.url,
    "created-at": existing?.["created-at"] || timestamp, "updated-at": timestamp,
  };
  return notice;
}

export function removeWorkspaceNotice(notices: NoticeEntry[], id: string): NoticeEntry[] {
  return notices.filter(notice => notice["notice-id"] !== id);
}

export function applyWorkspaceNoticeDraft(notices: NoticeEntry[], id: string, notice: NoticeEntry | null): NoticeEntry[] {
  const nextNotices = removeWorkspaceNotice(notices, id);
  if (notice) nextNotices.push(notice);
  return sortNotices(nextNotices);
}
