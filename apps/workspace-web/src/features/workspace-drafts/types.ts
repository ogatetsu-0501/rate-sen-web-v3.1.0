import type { Dispatch, SetStateAction } from "react";
import type { NoticeEntry, PartsData, PlayerRecord, PendingLoginCredential, WorkspaceAccess } from "@shared/types";
import type { TournamentBundle, WorkspaceData, WorkspaceLoadState } from "@workspace/types/workspaceType";
import type { savePartsDraft } from "@workspace/features/parts/partsStore";
import type { loadStaticPublicationStatus } from "@workspace/features/publish/staticPublicationClient";
import type { loadMasterDrafts, saveMasterDraft } from "./firestoreDrafts";
import type { restoreSelectedMasterDraft } from "./restoreSelectedMasterDraft";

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

export interface WorkspaceMasterDraftStorageOptions {
  uid: string;
  isStaticWorkspace: boolean;
  activeDraft?: ActiveWorkspaceDraft;
  baseRevision: number;
  masterDraftTokens: Record<string, string>;
  assertCanManageGlobal: () => void;
  currentDraftTargetKey: (kind: MasterDraftCollection, id: string, revision: number) => Promise<string | undefined>;
  saveMasterDraft: typeof saveMasterDraft;
  loadMasterDrafts: typeof loadMasterDrafts;
  setMasterDraftTokens: Dispatch<SetStateAction<Record<string, string>>>;
  setActiveDraft: Dispatch<SetStateAction<ActiveWorkspaceDraft | undefined>>;
}

export type MasterDraftRestoreOptions = RestoreSelectedMasterDraftInput & {
  isStaticWorkspace: boolean;
  assertCanManageGlobal: () => void;
  captureCurrent: () => () => boolean;
  runBusy: (action: () => Promise<void>, message: string, isCurrent: () => boolean) => Promise<void>;
  restoreSelectedMasterDraft: typeof restoreSelectedMasterDraft;
  savePartsDraft: typeof savePartsDraft;
  setData: Dispatch<SetStateAction<WorkspaceData>>;
  setPendingCredentials: Dispatch<SetStateAction<PendingLoginCredential[]>>;
  setPartsData: Dispatch<SetStateAction<PartsData | null>>;
  setPartsDirty: Dispatch<SetStateAction<boolean>>;
  setMasterDraftTokens: Dispatch<SetStateAction<Record<string, string>>>;
};

export interface DiscardActiveDraftOptions {
  scope: {
    isStaticWorkspace: boolean;
    activeDraft: ActiveWorkspaceDraft | undefined;
    uid: string;
  };
  confirmDiscard: (message: string) => boolean;
  deleteMatchingDraft: (input: DraftCleanupInput) => Promise<DraftCleanupResult>;
  refreshData: () => Promise<void>;
  setIsBusy: (isBusy: boolean) => void;
  setError: (message: string) => void;
}

export interface RebaseWorkspaceDraftOptions {
  access: WorkspaceAccess;
  draft: ActiveWorkspaceDraft;
  nextBase: PublishedDraftBase;
  committed: PlayerRecord[];
  loadPublicationStatus: () => ReturnType<typeof loadStaticPublicationStatus>;
  assertCanManageGlobal: () => void;
}

export interface RecoverWorkspaceDraftOnLoadOptions {
  isStaticWorkspace: boolean;
  initialServerDraft: ActiveWorkspaceDraft | undefined;
  uid: string;
  loadPublicationStatus: () => ReturnType<typeof loadStaticPublicationStatus>;
  onActiveDraft: (draft: ActiveWorkspaceDraft | undefined) => void;
}

export type DraftNavigation =
  | { page: "matches"; id: string; token: string }
  | { page: "players" | "parts" | "notices"; key: string; token: string };

export interface WorkspaceDraftLoadResult {
  data: WorkspaceData;
  parts: PartsData;
  navigation?: DraftNavigation;
}

export interface ApplyWorkspaceDraftOnLoadOptions {
  access: WorkspaceAccess;
  serverDraft: ActiveWorkspaceDraft | undefined;
  committed: PlayerRecord[];
  loadedData: WorkspaceData;
  loadedParts: PartsData;
  replaceTournamentBundle: (data: WorkspaceData, replacement: TournamentBundle) => WorkspaceData;
  recalculateWorkspaceInWorker: (data: WorkspaceData) => Promise<WorkspaceData>;
}

export interface WorkspaceDraftAutosaveOptions {
  accountUid: string;
  data: WorkspaceData;
  isLoading: boolean;
  loadState: WorkspaceLoadState;
  setError: (message: string) => void;
}
