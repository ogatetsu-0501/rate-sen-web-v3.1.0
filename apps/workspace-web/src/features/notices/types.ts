import type { NoticeEntry } from "@shared/types";

export interface NoticeDraftInput {
  "notice-id": string;
  "published-on": string;
  title: string;
  url: string;
}

export interface NoticesViewProps {
  notices: NoticeEntry[];
  isBusy: boolean;
  integrated?: boolean;
  onSave: (input: NoticeDraftInput) => void;
  onDelete: (noticeId: string) => void;
}
