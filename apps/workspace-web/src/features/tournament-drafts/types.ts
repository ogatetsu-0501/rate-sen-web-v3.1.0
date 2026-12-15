import type { Dispatch, SetStateAction } from "react";
import type { TournamentRecord } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import type { ActiveWorkspaceDraft } from "@workspace/features/workspace-drafts/types";
import type { loadTournamentDrafts, saveTournamentDraft } from "./firestoreDrafts";
import type { restoreSelectedTournamentDraft } from "./restoreSelectedTournamentDraft";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import type { DraftMetadata } from "@workspace/features/workspace-drafts/types";

/** 端末の下書きと公開済み版を区別する、本人専用の保存レコードです。 */
export interface TournamentDraftDocument extends DraftMetadata {
  "tournament-id": string;
}

export interface TournamentDraftInput {
  uid: string;
  bundle: TournamentBundle;
  baseRevision: number;
  baseTargetKey?: string;
  expectedToken?: string;
  isPublishing?: boolean;
}

export interface StoredTournamentDraft {
  document: TournamentDraftDocument;
  bundle: TournamentBundle;
}

/** 一覧表示用。大会の原本・試合データは画面に渡しません。 */
export interface TournamentDraftSummary {
  id: string;
  name: string;
  heldOn: string;
  savedAt: string;
  token: string;
}

export interface RestoreSelectedTournamentDraftOptions {
  uid: string;
  summary: Pick<TournamentDraftSummary, "id" | "token">;
  data: WorkspaceData;
  assertCanEditTournament: (tournament: TournamentRecord) => void;
  replaceTournamentBundle: (data: WorkspaceData, replacement: TournamentBundle) => WorkspaceData;
}

export interface WorkspaceTournamentDraftStorageOptions {
  uid: string;
  data: WorkspaceData;
  selectedTournamentId: string;
  draftTokens: Record<string, string>;
  assertCanEditTournament: (tournament: TournamentRecord) => void;
  currentDraftTargetKey: (id: string, revision: number) => Promise<string | undefined>;
  captureCurrent: () => () => boolean;
  runBusy: (action: () => Promise<void>, message: string, isCurrent?: () => boolean) => Promise<void>;
  loadTournamentDrafts: typeof loadTournamentDrafts;
  saveTournamentDraft: typeof saveTournamentDraft;
  restoreSelectedTournamentDraft: typeof restoreSelectedTournamentDraft;
  replaceTournamentBundle: Parameters<typeof restoreSelectedTournamentDraft>[0]["replaceTournamentBundle"];
  setData: Dispatch<SetStateAction<WorkspaceData>>;
  setDraftTokens: Dispatch<SetStateAction<Record<string, string>>>;
  setActiveDraft: Dispatch<SetStateAction<ActiveWorkspaceDraft | undefined>>;
  setSelectedTournamentId: (id: string) => void;
  setError: (message: string) => void;
}
