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

/** 一覧表示用。大会の原本・試合データは画面に渡しません。 */
export interface TournamentDraftSummary {
  id: string;
  name: string;
  heldOn: string;
  savedAt: string;
  token: string;
}
