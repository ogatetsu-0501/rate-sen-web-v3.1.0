import type { NoticeEntry, PartsData, PlayerRecord } from "@shared/types";

/** 保存対象に共通する版・競合情報です。 */
export interface DraftMetadata {
  version: 1;
  "base-revision": number;
  "draft-token": string;
  "saved-at": string;
  payload: string;
}
export type MasterDraftCollection = "player-drafts" | "parts-drafts" | "notice-drafts";
export type DraftCollection = MasterDraftCollection | "tournament-drafts";
export interface MasterDraftDocument extends DraftMetadata {
  "record-id": string;
}
export type MasterDraftValue =
  | { kind: "player"; "base-player-key": string; player: PlayerRecord | null }
  | { kind: "notice"; notice: NoticeEntry | null }
  | { kind: "parts"; parts: PartsData };
export interface MasterDraftInput {
  uid: string;
  collection: MasterDraftCollection;
  id: string;
  baseRevision: number;
  value: MasterDraftValue;
  expectedToken?: string;
}
export interface StoredMasterDraft {
  document: MasterDraftDocument;
  value: MasterDraftValue;
}
