import { isRatingPriorityBracketSlots } from "@shared/tournament-seed-slots.mjs";
import { isNonNegativePublicationRevision, isPublishedRevisionNumber } from "@shared/publicationRevision.mjs";
import type { StaticAdminRatingHistoryResponse } from "@shared/types/static-admin-api";
import type { RatingReplayHistory, RatingState } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import type { CloudflarePreviewDeploymentStatus } from "@workspace/features/publish/types";

/** APIの設定と認証情報を検証し、後続のリクエストで共通利用します。 */
export function validateConnection(apiBaseUrl: string, idToken: string): string {
  const baseUrl = apiBaseUrl.trim().replace(/\/$/, "");
  const isHttpsUrl = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(baseUrl);
  if (!isHttpsUrl || !idToken) {
    throw new Error("Cloudflare検証用APIのURLまたは認証情報が不正です。");
  }
  return baseUrl;
}

/** 読取・復元が同じ確定版を参照しているか照合します。予約の可否は呼出側で判定します。 */
export function isConfirmedPublicationRevision(
  state: Pick<CloudflarePreviewDeploymentStatus, "status" | "revision" | "published-revision">,
  expected: number,
): boolean {
  return state.status === "published" && state.revision === expected
    && state["published-revision"] === expected;
}

/** 公開状態の形式と確定リビジョンを照合します。 */
export function parseDeploymentStatus(value: unknown): CloudflarePreviewDeploymentStatus {
  const state = value as Partial<CloudflarePreviewDeploymentStatus> | null;
  const revision = state?.revision;
  const published = state?.["published-revision"];
  const hasValidRevision = isNonNegativePublicationRevision(revision)
    && isNonNegativePublicationRevision(published) && published <= revision;
  const hasValidStatus = !!state?.status && ["empty", "staged", "publishing", "published", "failed", "activation-uncertain"].includes(state.status);
  if (!state || !hasValidRevision || !hasValidStatus || typeof state["updated-at"] !== "string"
    || typeof state["error-code"] !== "string") {
    throw new Error("公開状態の応答が不正です。");
  }
  if (state.status === "published" && published !== revision) {
    throw new Error("公開済みリビジョンが一致しません。");
  }
  const receipt = state["published-draft-receipt"];
  // 旧応答では各補助項目は任意。存在する場合は下書きの復旧で使う前に検証します。
  const optionalPublicationReservedFlag = state["publication-reserved"];
  const draftToken = state["draft-token"];
  const targetId = state["draft-target-id"];
  const hasValidOptionalDraft = (optionalPublicationReservedFlag === undefined || typeof optionalPublicationReservedFlag === "boolean")
    && (draftToken === undefined || typeof draftToken === "string")
    && (targetId === undefined || typeof targetId === "string");
  if (!hasValidOptionalDraft || (receipt !== undefined && !hasValidPublicationReceipt(receipt, published))) {
    throw new Error("公開状態の応答が不正です。");
  }
  return state as CloudflarePreviewDeploymentStatus;
}

function hasValidPublicationReceipt(value: unknown, publishedRevision: number): boolean {
  if (!isRecord(value)) return false;
  const revision = value.revision;
  const isPublishedRevision = isPublishedRevisionNumber(revision) && revision <= publishedRevision;
  if (!isPublishedRevision) return false;
  return typeof value["draft-token"] === "string" && !!value["draft-token"].trim()
    && typeof value["draft-target-id"] === "string" && !!value["draft-target-id"].trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function isRatingState(value: unknown): value is RatingState {
  return isRecord(value) && Number.isFinite(value.rating)
    && isPositiveNumber(value.deviation) && isPositiveNumber(value.volatility)
    && (value["last-participated-on"] === undefined || isDate(value["last-participated-on"]));
}

function isRatingHistory(value: unknown): value is RatingReplayHistory {
  if (!isRecord(value) || value.version !== 1
    || !Array.isArray(value.checkpoints) || !Array.isArray(value.resets)) return false;
  return value.checkpoints.every((checkpoint: unknown) => isRecord(checkpoint)
    && typeof checkpoint["event-key"] === "string" && !!checkpoint["event-key"]
    && isRecord(checkpoint.players) && Object.values(checkpoint.players).every(isRatingState))
    && value.resets.every((reset: unknown) => isRecord(reset)
      && typeof reset["reset-id"] === "string" && !!reset["reset-id"]
      && isDate(reset["held-on"])
      && typeof reset["created-at"] === "string" && Number.isFinite(Date.parse(reset["created-at"])));
}

/** 計算に渡す前に、レート履歴の公開版と各行の必須項目を検証します。 */
export function parseRatingHistory(value: unknown, revision: number): StaticAdminRatingHistoryResponse["history"] {
  if (!isRecord(value) || value.revision !== revision || !isRatingHistory(value.history)) {
    throw new Error("確定レート履歴が一致しません。");
  }
  return value.history;
}

/** 原本の版と、操作画面で使う試合行を照合してから公開版を置き換えます。 */
export function parseEditableTournament(value: unknown, id: string, revision: number | undefined): TournamentBundle {
  const invalid = () => new Error("管理用大会原本が一致しません。");
  // 入れ物の形式と、要求した大会・版が一致するかを先に照合します。
  if (!isRecord(value) || value.version !== 2 || !isRecord(value.tournament)) throw invalid();
  const { tournament } = value;
  const isRequestedTournament = tournament["tournament-id"] === id
    && revision !== undefined && tournament.revision === revision;
  if (!isRequestedTournament) throw invalid();

  const hasName = typeof tournament["tournament-name"] === "string" && !!tournament["tournament-name"].trim();
  const hasHeldOn = typeof tournament["held-on"] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(tournament["held-on"]);
  const hasFinalizedAt = typeof tournament["finalized-at"] === "string" && !!tournament["finalized-at"].trim();
  if (!(hasName && hasHeldOn && hasFinalizedAt)) throw invalid();

  const participantIds = tournament["participant-ids"];
  const hasParticipantIds = Array.isArray(participantIds)
    && participantIds.every((player: unknown) => typeof player === "string");
  if (!hasParticipantIds || !Array.isArray(value.matches)) throw invalid();
  if (tournament["tournament-seed-slots"] !== undefined && (
    tournament["tournament-format"] !== "tournament-only"
    || !isRatingPriorityBracketSlots(tournament["tournament-seed-slots"], participantIds)
  )) throw invalid();
  const participants = new Set<unknown>(participantIds);
  // 旧原本の未入力スコアは維持し、値があるときだけ数値型を要求します。
  const isScore = (score: unknown) => score === null || score === undefined || Number.isFinite(score);
  const hasValidMatches = value.matches.every((match: unknown) => isRecord(match)
    && typeof match["match-id"] === "string" && !!match["match-id"].trim()
    && participants.has(match["player-1-management-id"]) && participants.has(match["player-2-management-id"])
    && isScore(match["player-1-score"]) && isScore(match["player-2-score"]));
  if (!hasValidMatches) throw invalid();
  const { version, ...bundle } = value;
  // その他の大会項目と任意の計算結果は、Workerが返した原本のまま保持します。
  return bundle as unknown as TournamentBundle;
}
