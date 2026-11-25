import type { TournamentBundle } from "@workspace/types/workspaceType";
import type { StoredTournamentDraft, TournamentDraftDocument } from "./types";

const MAX_PAYLOAD_BYTES = 700_000;
const TOURNAMENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

/** 派生レートを別に保存せず、大会設定と試合入力だけを一時保存します。 */
export function serializeTournamentDraft(bundle: TournamentBundle): string {
  const payload = JSON.stringify({ tournament: bundle.tournament, matches: bundle.matches });
  const isTooLarge = new TextEncoder().encode(payload).byteLength > MAX_PAYLOAD_BYTES;
  if (isTooLarge) throw new Error("大会の一時保存データが700KBを超えています。");
  return payload;
}

/** Firestoreの下書きは確定原本ではありません。復元前に最低限の構造を確認します。 */
export function parseTournamentDraft(value: unknown, tournamentId: string): StoredTournamentDraft {
  const document = value as TournamentDraftDocument;
  const isValid = !!document && document.version === 1
    && TOURNAMENT_ID_PATTERN.test(tournamentId)
    && document["tournament-id"] === tournamentId
    && Number.isSafeInteger(document["base-revision"]) && document["base-revision"] >= 0
    && typeof document["draft-token"] === "string" && !!document["draft-token"]
    && typeof document["saved-at"] === "string" && Number.isFinite(Date.parse(document["saved-at"]))
    && typeof document.payload === "string";
  if (!isValid) throw new Error("大会の一時保存情報が不正です。");
  const bundle = JSON.parse(document.payload) as TournamentBundle;
  const tournament = bundle?.tournament;
  const hasValidBundle = !!tournament && tournament["tournament-id"] === tournamentId
    && typeof tournament["tournament-name"] === "string"
    && Array.isArray(tournament["participant-ids"])
    && Number.isSafeInteger(tournament.revision) && tournament.revision >= 1
    && Array.isArray(bundle.matches);
  if (!hasValidBundle) throw new Error("大会の一時保存内容が不正です。");
  return { document, bundle };
}

/** 同じ内容は再保存不要。別端末で更新された下書きは明示復元まで上書きしません。 */
export function resolveDraftWrite(
  existing: TournamentDraftDocument | undefined,
  next: TournamentDraftDocument,
  expectedToken?: string,
): TournamentDraftDocument {
  if (existing) {
    const isSame = existing.payload === next.payload
      && existing["base-revision"] === next["base-revision"];
    if (isSame) return existing;
    const canReplace = !!expectedToken && existing["draft-token"] === expectedToken;
    if (!canReplace) throw new Error("別端末の一時保存があります。復元してから再度保存してください。");
  } else if (expectedToken) {
    throw new Error("一時保存が削除されています。最新の公開情報を確認してください。");
  }
  return next;
}
