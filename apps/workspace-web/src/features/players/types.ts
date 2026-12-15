import type { User } from "firebase/auth";
import type { Dispatch, SetStateAction } from "react";
import type {
  PendingLoginCredential,
  PlayerRecord,
  RatingState,
  RatingStateDocument,
  WorkspaceAccess,
} from "@shared/types";
import type { applyPlayersToFirebase as applyLegacyPlayers } from "@workspace/lib/firebase";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import type { MasterDraftValue } from "@workspace/features/workspace-drafts/types";

export interface PlayersViewProps {
  players: PlayerRecord[];
  committedPlayers: PlayerRecord[];
  pendingCredentials: PendingLoginCredential[];
  dirtyPlayerIds: string[];
  protectedPlayerIds: Set<string>;
  publishedRatingState: RatingStateDocument | null;
  isBusy: boolean;
  integrated?: boolean;
  authSettings?: PlayerAuthSettingsContext;
  canEditPlayer?: (player: PlayerRecord) => boolean;
  onSaveDraft: (
    player: PlayerRecord,
    credential: PendingLoginCredential | null,
    shouldPublish?: boolean,
  ) => Promise<void>;
  onDeleteDraft: (playerId: string) => Promise<void>;
  onApply: () => Promise<void>;
}

/** 公開用下書きとは独立した認証状態です。 */
export interface PlayerAuthState {
  "login-id": string;
  "firebase-uid": string;
  "is-login-enabled": boolean;
}

export interface PlayerAuthSettingsContext {
  baseUrl: string;
  revision: number;
  user: User;
}

export interface PlayerAuthSettingsProps {
  context: PlayerAuthSettingsContext;
  playerId: string;
  isBusy: boolean;
}

export interface PlayerAuthChange {
  "player-id": string;
  "login-id": string;
  "is-login-enabled": boolean;
  "expected-auth": PlayerAuthState | null;
}

export interface PlayerAuthResponse {
  revision: number;
  "player-id": string;
  auth: PlayerAuthState | null;
  changed?: boolean;
}

export interface PlayerMasterListProps {
  players: PlayerRecord[];
  selectedPlayerId: string;
  dirtyIdSet: ReadonlySet<string>;
  integrated: boolean;
  publishedRatingState: RatingStateDocument | null;
  onSelect: (playerId: string) => void;
}

export interface PlayerPublishedRatingCardProps {
  publishedRating: RatingState | undefined;
  publishedRank: number | undefined;
}

export type PlayerDraftDeletionResult = { error: string } | { message: string } | undefined;

export interface PlayerDraftInput {
  draft: PlayerRecord;
  createLoginAccount: boolean;
  password: string;
  passwordConfirmation: string;
  timestamp: PlayerRecord["updated-at"];
}

export interface PlayerDraftResult {
  player: PlayerRecord;
  credential: PendingLoginCredential | null;
}

export interface WorkspacePlayerActionsOptions {
  access: WorkspaceAccess;
  data: WorkspaceData;
  committedPlayers: PlayerRecord[];
  protectedPlayerIds: Set<string>;
  unsyncedPlayerIds: string[];
  pendingCredentials: PendingLoginCredential[];
  isStaticWorkspace: boolean;
  captureCurrent: () => () => boolean;
  recalculateWorkspaceInWorker: (data: WorkspaceData) => Promise<WorkspaceData>;
  applyPlayersToFirebase: typeof applyLegacyPlayers;
  runBusy: (action: () => Promise<void>, message: string, isCurrent?: () => boolean) => Promise<void>;
  persistMasterDraft: (id: string, value: Extract<MasterDraftValue, {kind: "player"}>, isCurrent: () => boolean) => Promise<string>;
  handlePublishMasterDraft: (token: string) => Promise<void>;
  setData: Dispatch<SetStateAction<WorkspaceData>>;
  setPendingCredentials: Dispatch<SetStateAction<PendingLoginCredential[]>>;
  setCommittedPlayers: (players: PlayerRecord[]) => void;
  setError: (message: string) => void;
  setStatus: (message: string) => void;
}

export type PlayerAuthReadResponse = Omit<PlayerAuthResponse, "changed">;
export type PlayerAuthWriteResponse = Omit<PlayerAuthReadResponse, "auth"> & {
  auth: PlayerAuthState;
  changed: boolean;
};

export interface PreparePlayerDraftDeletionOptions {
  access: WorkspaceAccess;
  playerId: string;
  players: PlayerRecord[];
  committedPlayers: PlayerRecord[];
  protectedPlayerIds: ReadonlySet<string>;
}
