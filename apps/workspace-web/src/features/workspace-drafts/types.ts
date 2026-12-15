import type { NoticeEntry, PartsData, PlayerRecord, WorkspaceAccess } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";

/** 保存対象に共通する版・競合情報です。 */
export interface DraftMetadata {
  version: 1;
  "base-revision": number;
  /** 編集開始時の対象だけを識別する比較値。旧下書きでは未設定です。 */
  "base-target-key"?: string;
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
/** お知らせ・パーツの保存と公開に共通する操作。保存値は対象の種類に限定します。 */
export interface MasterDraftSaveActions<Kind extends "notice" | "parts"> {
  isStaticWorkspace: boolean;
  assertCanManageGlobal: () => void;
  captureCurrent: () => () => boolean;
  runBusy: (action: () => Promise<void>, successMessage: string, isCurrent: () => boolean) => Promise<void>;
  persistMasterDraft: (id: string, value: Extract<MasterDraftValue, { kind: Kind }>, isCurrent: () => boolean) => Promise<string>;
  publishMasterDraft: (savedToken: string) => Promise<void>;
  setStatus: (message: string) => void;
}

export interface MasterDraftInput {
  uid: string;
  id: string;
  baseRevision: number;
  baseTargetKey?: string;
  value: MasterDraftValue;
  expectedToken?: string;
  isPublishing?: boolean;
}
export interface StoredMasterDraft {
  document: MasterDraftDocument;
  value: MasterDraftValue;
}

/** 確定処理が取得した下書きの同一性。確定済み内容に対応する場合だけ削除します。 */
export interface DraftCleanupInput {
  uid: string;
  collection: DraftCollection;
  id: string;
  expected: DraftMetadata;
  allowPublishing?: boolean;
}
export type DraftCleanupResult = "deleted" | "missing" | "changed";

/** 確定には申請IDが必要ですが、解除には渡しません。 */
export type PublicationLockTransition = [action: "commit", proposalId: string] | [action: "release"];

/** 管理者ごとに唯一の編集中レコードです。 */
export interface ActiveWorkspaceDraft {
  "draft-kind": DraftCollection;
  "target-id": string;
  document: DraftMetadata;
  "is-publishing"?: boolean;
  "commit-started"?: boolean;
  "proposal-id"?: string;
}


/** 公開済みの入力を編集用データと分離して保持します。 */
export interface PublishedDraftBase {
  revision: number;
  data: Pick<WorkspaceData, "tournaments" | "notices">;
  parts: PartsData;
}

export interface DraftTargetKeyInput {
  kind: DraftCollection;
  id: string;
  base: PublishedDraftBase;
}

export interface DraftRebaseInput {
  draft: ActiveWorkspaceDraft;
  revision: number;
  targetKey?: string;
  isPlayerBaseMatching?: boolean;
}

export interface RestoreSelectedMasterDraftInput {
  access: WorkspaceAccess;
  kind: MasterDraftCollection;
  summary: { id: string; token: string };
  data: WorkspaceData;
  committedPlayers: PlayerRecord[];
  protectedPlayerIds: ReadonlySet<string>;
  usedPartIds: ReadonlySet<string>;
  loadConfirmedPlayers: (revision: number) => Promise<PlayerRecord[]>;
  assertConfirmedRevision: (revision: number) => Promise<void>;
}

export type RestoredMasterDraft =
  | { kind: "player"; data: WorkspaceData }
  | { kind: "parts"; parts: PartsData }
  | { kind: "notice"; notice: NoticeEntry | null };
