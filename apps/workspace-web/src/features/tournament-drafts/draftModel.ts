import { isPublishedRevisionNumber } from "@shared/publicationRevision.mjs";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import type { StoredTournamentDraft, TournamentDraftDocument } from "./types";

import { isDraftMetadata, serializeDraft } from "@workspace/features/workspace-drafts/draftModel";
export { resolveDraftWrite } from "@workspace/features/workspace-drafts/draftModel";

/** 派生レートを別に保存せず、大会設定と試合入力だけを一時保存します。 */
export function serializeTournamentDraft(bundle: TournamentBundle): string {
  return serializeDraft({ tournament: bundle.tournament, matches: bundle.matches });
}

/** Firestoreの下書きは確定原本ではありません。復元前に最低限の構造を確認します。 */
export function parseTournamentDraft(value: unknown, tournamentId: string): StoredTournamentDraft {
  const document = value as TournamentDraftDocument;
  const isValid = isDraftMetadata(document, tournamentId) && document["tournament-id"] === tournamentId;
  if (!isValid) throw new Error("大会の一時保存情報が不正です。");
  const bundle = JSON.parse(document.payload) as TournamentBundle;
  const tournament = bundle?.tournament;
  const hasValidBundle = !!tournament && tournament["tournament-id"] === tournamentId
    && typeof tournament["tournament-name"] === "string"
    && Array.isArray(tournament["participant-ids"])
    && isPublishedRevisionNumber(tournament.revision)
    && Array.isArray(bundle.matches);
  if (!hasValidBundle) throw new Error("大会の一時保存内容が不正です。");
  return { document, bundle };
}

