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
