import type { TournamentBundle } from "@workspace/types/workspaceType";

/** 端末の下書きと公開済み版を区別する、本人専用の保存レコードです。 */
export interface TournamentDraftDocument {
  version: 1;
  "tournament-id": string;
  "base-revision": number;
  "draft-token": string;
  "saved-at": string;
  payload: string;
}

export interface TournamentDraftInput {
  uid: string;
  bundle: TournamentBundle;
  baseRevision: number;
  expectedToken?: string;
}

export interface StoredTournamentDraft {
  document: TournamentDraftDocument;
  bundle: TournamentBundle;
}
