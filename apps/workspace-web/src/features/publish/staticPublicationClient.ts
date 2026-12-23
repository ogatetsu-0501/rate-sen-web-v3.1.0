import type { StaticEditableTournamentsResponse, StaticPublicationReleaseResponse, StaticPublicationReserveRequest, StaticPublicationReserveResponse } from "@shared/types/static-admin-api";
import { STATIC_RECONCILIATION_UNCONFIRMED } from "@shared/static-publication-messages.mjs";
import { markPublicationPostTransportFailure, PlayerDeletionRejected } from "./publicationTransportFailure";
import { isPublishedRevisionNumber } from "@shared/publicationRevision.mjs";
import { fetchAuthenticatedJson } from "@shared/authenticatedJsonFetch";
import { withReadDeadline } from "@shared/readDeadline";
import { STATIC_PUBLICATION_PATHS as PATHS } from "@shared/static-publication-paths.mjs";
import type { PlayerRecord, RatingReplayHistory, WorkspaceAccess } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import type { CloudflarePreviewDeploymentStatus, ScopedTournamentCalculationInput, ScopedTournamentCommitResult,
  ScopedMasterPublicationRequest, StaticTournamentRequest, StaticTournamentCommitRequest } from "@workspace/features/publish/types";
import { parseDeploymentStatus, parseEditableTournament, parseRatingHistory, validateConnection } from "./cloudflarePublicationProtocol";
import { PublicationReflectionPending } from "./publicationReflection";

const MASTER_PATHS = {
  "player-add": PATHS.playerAdd,
  "player-display-update": PATHS.playerDisplay,
  "player-delete": PATHS.playerDelete,
  "part-add": PATHS.parts,
  "notice-update": PATHS.notices,
} as const;

const TOURNAMENT_CALCULATION_HINTS = new Set([
  "大会変更申請が不正です。",
  "大会の計算に必要な確定データを読み取れません。",
  "大会処理に必要な鍵の読み取り準備に失敗しました。",
]);

/** 新形式専用の固定API。失敗してもR2へフォールバックしない。 */
async function request(base: string, token: string, path: string, body?: object): Promise<unknown> {
  const url = validateConnection(base, token) + path;
  // 送信結果が不明な公開操作には、読取り期限や自動再試行を適用しません。
  return body ? requestOnce(url, token, body)
    : withReadDeadline("公開API", signal => requestOnce(url, token, undefined, signal, path === PATHS.status));
}

async function requestOnce(url: string, token: string, body?: object, signal?: AbortSignal, isStatusRead = false): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchAuthenticatedJson(url, token, { method: body ? "POST" : "GET", body, signal });
  } catch (error) {
    if (body) {
      markPublicationPostTransportFailure(error);
      throw error;
    }
    signal?.throwIfAborted();
    const target = isStatusRead ? "公開状態" : "管理用データ";
    throw new Error(target + "を取得できませんでした。通信状態を確認して再試行してください。");
  }
  if (!response.ok) {
    // 認証済みの版指定GETのみ、Workerの反映途中エラーとして再照合できます。
    if (!body && response.status === 409 && new URL(url).searchParams.has("revision")) {
      const reason: unknown = await response.json().catch(() => null);
      if (isResponseRecord(reason) && reason.error === "確定済み公開版を確認できません。") {
        throw new PublicationReflectionPending();
      }
    }
    // 計算準備の既知の固定案内だけを表示し、確定結果不明時の復旧案内は変えません。
    if (body && (response.status === 400 || response.status === 401)
      && new URL(url).pathname === PATHS.tournamentCalculation) {
      const reason: unknown = await response.json().catch(() => null);
      if (isResponseRecord(reason) && typeof reason.error === "string" && TOURNAMENT_CALCULATION_HINTS.has(reason.error)) {
        throw new Error(reason.error);
      }
    }
    if (body && response.status === 409 && new URL(url).pathname === PATHS.playerDelete) {
      const reason: unknown = await response.json().catch(() => null);
      if (isResponseRecord(reason) && typeof reason.error === "string" && [
        "過去大会への参加履歴がある選手は削除できません。",
        "ログイン登録済みの選手は削除できません。",
        "確定レート履歴がある選手は削除できません。",
      ].includes(reason.error)) throw new PlayerDeletionRejected(reason.error);
    }
    // 確定結果が不明な間は、別の公開を案内しません。
    if (body && response.status === 503 && new URL(url).pathname === PATHS.reconcile
      && /^application\/json(?:\s*;|$)/i.test(response.headers.get("content-type")?.trim() ?? "")) {
      const reason: unknown = await withReadDeadline("公開結果の照合", () => response.json()).catch(() => null);
      if (isResponseRecord(reason) && reason.error === STATIC_RECONCILIATION_UNCONFIRMED) {
        throw new Error(STATIC_RECONCILIATION_UNCONFIRMED);
      }
    }
    const message = response.status === 409 ? "公開処理が競合しています。最新の公開状態を確認してください。"
      : "Static Assetsの公開操作に失敗しました (HTTP " + response.status + ")。";
    throw new Error(message);
  }
  try {
    return await response.json();
  } catch {
    throw new Error("公開APIの応答を読み取れません。最新の公開状態を確認してください。");
  }
}

export async function loadStaticPublicationStatus(base: string, token: string): Promise<CloudflarePreviewDeploymentStatus> {
  return parseDeploymentStatus(await request(base, token, PATHS.status));
}

/** 計算開始時に固定した申請を、そのまま確定リクエストにも使用する。 */
export async function loadStaticTournamentCalculation(base: string, token: string, proposal: StaticTournamentRequest): Promise<ScopedTournamentCalculationInput> {
  const result = await request(base, token, PATHS.tournamentCalculation, proposal) as ScopedTournamentCalculationInput;
  const isCalculationInputValid = result?.revision === proposal["expected-revision"] && result.proposalId === proposal["draft-token"]
    && result.tournamentId === proposal.tournament["tournament-id"] && result["asset-format"] === "static-v1"
    && result["statistics-input-mode"] === "browser-v1" && Array.isArray(result["rating-prefix"])
    && Array.isArray(result["statistics-inputs"]) && Array.isArray(result.bundles);
  if (!isCalculationInputValid) throw new Error("確定済み計算入力が一致しません。");
  return result;
}

function parseCommit(value: unknown, revision: number, format: "tournament" | "master"): ScopedTournamentCommitResult {
  // マスターの確定応答はrevisionのみ、大会の確定応答はpublished-revisionも返します。
  const publishedRevision = revision + 1;
  const hasExpectedRevision = isResponseRecord(value) && value.revision === publishedRevision
    && Number.isSafeInteger(publishedRevision);
  const isConfirmed = hasExpectedRevision && value.status === "published"
    && (format !== "tournament" || value["published-revision"] === publishedRevision);
  if (!isConfirmed) {
    throw new Error("公開完了を確認できません。最新の公開状態を確認してください。");
  }
  return { revision: publishedRevision, status: "published", "published-revision": publishedRevision };
}

/** 新APIは保存と配信を一度で確定するので、旧deploy APIを呼ばない。 */
export async function commitStaticTournament(base: string, token: string, input: StaticTournamentCommitRequest): Promise<ScopedTournamentCommitResult> {
  return parseCommit(await request(base, token, PATHS.tournamentCommit, input), input.proposal["expected-revision"], "tournament");
}

export async function publishStaticMaster(base: string, token: string, input: ScopedMasterPublicationRequest): Promise<ScopedTournamentCommitResult> {
  const { kind, ...payload } = input;
  delete payload["reservation-token"];
  return parseCommit(await request(base, token, MASTER_PATHS[kind], payload), input["expected-revision"], "master");
}

/** 結果不明時は配信APIへの再POSTではなく、実配信版の照合だけを依頼する。 */
export async function reconcileStaticPublication(base: string, token: string): Promise<CloudflarePreviewDeploymentStatus> {
  await request(base, token, PATHS.reconcile, {});
  return loadStaticPublicationStatus(base, token);
}

export async function releaseStaticReservation(base: string, token: string, draftToken: string): Promise<void> {
  const result = await request(base, token, PATHS.release, { token: draftToken });
  const released: StaticPublicationReleaseResponse["status"] = "released";
  if (!isResponseRecord(result) || result.status !== released) {
    throw new Error("公開予約の解除を確認できません。最新の公開状態を確認してください。");
  }
}

/** 確定版を読み込む3経路では同じ公開番号の形式を使います。 */
function assertPublishedRevision(revision: number): void {
  if (!isPublishedRevisionNumber(revision)) throw new Error("公開番号が不正です。");
}

export async function loadStaticRatingHistory(base: string, token: string, revision: number): Promise<RatingReplayHistory> {
  assertPublishedRevision(revision);
  return parseRatingHistory(await request(base, token, PATHS.ratingHistory + "?revision=" + revision), revision);
}

function isResponseRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** 同じ公開版と確認できた一覧だけを、個別の行検証へ渡します。 */
function readRevisionList(value: unknown, revision: number, key: "tournament-ids" | "players", error: string): unknown[] {
  const rows = isResponseRecord(value) && value.revision === revision ? value[key] : undefined;
  if (!Array.isArray(rows)) throw new Error(error);
  return rows;
}

/** マスターのFirestore確定前に、固定下書きトークンで予約します。 */
export async function reserveStaticDraft(base: string, token: string, revision: number, draftToken: string): Promise<void> {
  const payload: StaticPublicationReserveRequest = { "expected-revision": revision, token: draftToken };
  const result = await request(base, token, PATHS.reserve, payload);
  if (!isExpectedReservation(result, draftToken)) {
    throw new Error("公開予約の応答が不正です。");
  }
}

function isExpectedReservation(value: unknown, token: string): value is StaticPublicationReserveResponse {
  return isResponseRecord(value) && value.token === token && Number.isFinite(value["expires-at"]);
}

/** 編集権のある大会だけ管理用原本へ置換し、他大会の運営情報は取得しません。 */
export async function loadStaticEditableTournaments(base: string, token: string, revision: number, bundles: TournamentBundle[]): Promise<TournamentBundle[]> {
  assertPublishedRevision(revision);
  const error = "編集可能大会の一覧が不正です。";
  const ids = readRevisionList(await request(base, token, PATHS.editableTournaments + "?revision=" + revision),
    revision, "tournament-ids", error);
  const published = new Map(bundles.map(bundle => [bundle.tournament["tournament-id"], bundle]));
  const isTournamentIdListValid = new Set(ids).size === ids.length
    && ids.every((id): id is StaticEditableTournamentsResponse["tournament-ids"][number] => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && published.has(id));
  if (!isTournamentIdListValid) throw new Error(error);
  const originals = new Map<string, TournamentBundle>();
  // 同時通信数を抑え、確定原本の大会ID・revisionを照合します。
  for (let start = 0; start < ids.length; start += 8) {
    const group = await Promise.all(ids.slice(start, start + 8).map(async id => {
      const item = await request(base, token, PATHS.tournamentPrefix + id + "?revision=" + revision);
      const publishedTournament = published.get(id)?.tournament;
      const original = parseEditableTournament(item, id, publishedTournament?.revision);
      if (JSON.stringify(original.tournament["tournament-seed-slots"])
        !== JSON.stringify(publishedTournament?.["tournament-seed-slots"])) {
        throw new Error("管理用大会原本のシード配置が公開済み大会と一致しません。");
      }
      return [id, original] as const;
    }));
    for (const [id, bundle] of group) originals.set(id, bundle);
  }
  return bundles.map(bundle => originals.get(bundle.tournament["tournament-id"]) ?? bundle);
}


/** 確定済み選手を取得する。他管理者のログイン属性は取得せず、既存画面の型に合わせて空欄にする。 */
export async function loadStaticPlayers(base: string, token: string, revision: number, access: WorkspaceAccess): Promise<PlayerRecord[]> {
  assertPublishedRevision(revision);
  const rows = readRevisionList(await request(base, token, PATHS.players + "?revision=" + revision),
    revision, "players", "確定選手一覧が一致しません。");
  const ids = new Set<string>();
  const players: PlayerRecord[] = [];
  for (const player of rows) {
    if (!isResponseRecord(player)) throw new Error("確定選手の形式が不正です。");
    const { "management-id": id, "player-name": name, "created-by-uid": owner,
      "created-at": createdAt, "updated-at": updatedAt, "is-active": isActive, "is-anonymous": isAnonymous,
      "is-rating-participant": isRatingParticipant, "is-login-enabled": isLoginEnabled } = player;
    const isPlayerRecordValid = typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && !ids.has(id)
      && typeof name === "string" && !!name.trim()
      && (owner === undefined || typeof owner === "string")
      && typeof createdAt === "string" && Number.isFinite(Date.parse(createdAt))
      && typeof updatedAt === "string" && Number.isFinite(Date.parse(updatedAt))
      && typeof isActive === "boolean" && typeof isAnonymous === "boolean"
      && typeof isRatingParticipant === "boolean" && typeof isLoginEnabled === "boolean";
    if (!isPlayerRecordValid) throw new Error("確定選手の形式が不正です。");
    const canEdit = access.role === "super-admin" || owner === access.uid;
    const loginId = player["login-id"];
    const firebaseUid = player["firebase-uid"];
    const hasValidAuthFields = canEdit ? typeof loginId === "string" && typeof firebaseUid === "string"
      : !Object.hasOwn(player, "login-id") && !Object.hasOwn(player, "firebase-uid");
    if (!hasValidAuthFields) throw new Error("確定選手の認証属性が不正です。");
    ids.add(id);
    players.push({
      "management-id": id, "player-name": name,
      "is-active": isActive, "is-anonymous": isAnonymous,
      "is-rating-participant": isRatingParticipant, "is-login-enabled": isLoginEnabled,
      "created-at": createdAt, "updated-at": updatedAt,
      "login-id": typeof loginId === "string" ? loginId : "", "firebase-uid": typeof firebaseUid === "string" ? firebaseUid : "",
      ...(owner ? { "created-by-uid": owner } : {}),
    });
  }
  return players.sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
}
