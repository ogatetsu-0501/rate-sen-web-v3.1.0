import { isNonNegativePublicationRevision } from "../../packages/shared/src/publicationRevision.mjs";
import { hasStandardUuid } from "../../packages/shared/src/uuid-format.mjs";
import { hasCanonicalSha256Hex } from "../../packages/shared/src/sha256-hex-format.mjs";
import { legacyWorkerErrorStatus } from "./publication-errors.mjs";
// Static Assetsの公開状態だけを保持します。大会・対戦原本・鍵は保存しません。
const STATE_KEY = "publication-state";
const COORDINATOR_NAME = "static-assets-publication";
const LEASE_MS = 15 * 60 * 1000;
// Firestoreのトランザクション上限270秒より長い確定保護期間を設定します。
const AUTH_COMMIT_LEASE_MS = 6 * 60 * 1000;

export class CoordinatorError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

function validVersion(value) {
  return typeof value?.versionId === "string" && hasStandardUuid(value.versionId)
    && typeof value.deploymentId === "string" && hasStandardUuid(value.deploymentId);
}

function sameVersion(left, right) {
  return validVersion(left) && validVersion(right)
    && left.versionId === right.versionId && left.deploymentId === right.deploymentId;
}

function validOwner(value) {
  return typeof value === "string" && !!value.trim() && value.length <= 128;
}

function isExpired(reservation, now) {
  return reservation.phase !== "activation" && reservation["expires-at"] <= now;
}

function assertReservation(state, input, now) {
  const reservation = state.reservation;
  const matches = !!reservation && reservation.owner === input.owner && reservation.fence === input.fence;
  if (!matches || isExpired(reservation, now)) throw new CoordinatorError("公開予約が失効または変更されています。");
  return reservation;
}

/** 配信済み版の初期登録は信頼済みWorkerからだけ実行し、既存状態の上書きを禁止します。 */
function initialize(state, input) {
  const digest = input["catalog-digest"] ?? null;
  const validDigest = digest === null || (typeof digest === "string" && hasCanonicalSha256Hex(digest));
  if (!isNonNegativePublicationRevision(input.revision) || !validVersion(input.active) || !validDigest) {
    throw new CoordinatorError("初期公開状態が不正です。", 400);
  }
  if (state) {
    if (state.revision !== input.revision || !sameVersion(state.active, input.active) || state["catalog-digest"] !== digest) {
      throw new CoordinatorError("既存の公開状態が初期登録と一致しません。");
    }
    return state;
  }
  return { revision: input.revision, active: input.active, "catalog-digest": digest, reservation: null };
}

/** 同一配信先に対する更新は、最新版と照合してから一つだけ予約します。 */
function reserve(state, input, now, kind) {
  const valid = validOwner(input.owner) && typeof input.token === "string" && hasStandardUuid(input.token)
    && isNonNegativePublicationRevision(input.revision) && validVersion(input.active);
  if (!valid) throw new CoordinatorError("公開予約の入力が不正です。", 400);
  if (state.revision !== input.revision || !sameVersion(state.active, input.active)) {
    throw new CoordinatorError("最新の配信版から計算し直してください。");
  }
  if (["code", "auth", "official-sync"].includes(kind) && (!state["catalog-digest"] || input["catalog-digest"] !== state["catalog-digest"])) {
    throw new CoordinatorError("更新の基準データが一致しません。");
  }
  if (kind === "official-sync" && (!hasCanonicalSha256Hex(input["source-digest"] ?? "") || !hasCanonicalSha256Hex(input["next-catalog-digest"] ?? ""))) {
    throw new CoordinatorError("同期の照合値が不正です。", 400);
  }
  const current = state.reservation;
  if (current && !isExpired(current, now)) {
    const isRetry = current.owner === input.owner && current.token === input.token && current.phase === "reserved"
      && current.kind === kind && !["auth", "official-sync"].includes(kind);
    if (isRetry) return state;
    throw new CoordinatorError("別の公開処理が進行中です。");
  }
  return { ...state, reservation: {
    owner: input.owner, token: input.token, fence: crypto.randomUUID(),
    phase: "reserved", "expires-at": now + LEASE_MS,
    ...(kind ? { kind } : {}),
    ...(kind === "official-sync" ? { "source-digest": input["source-digest"], "next-catalog-digest": input["next-catalog-digest"] } : {}),
  } };
}

/** 外部デプロイの前後を区別し、期限切れの古い処理から状態を変更できないようにします。 */
function advance(state, action, input, now) {
  const reservation = assertReservation(state, input, now);
  const phase = reservation.phase;
  // 認証専用予約は一般公開・コード更新・下書き解除に流用できません。
  if (reservation.kind === "auth") {
    if (action === "start-auth-commit" && phase === "reserved") {
      return { ...state, reservation: { ...reservation, phase: "auth-commit", "expires-at": now + AUTH_COMMIT_LEASE_MS } };
    }
    if (action === "release-auth" && ["reserved", "auth-commit"].includes(phase)) {
      return { ...state, reservation: null };
    }
    throw new CoordinatorError("認証更新の予約を別の処理に使用できません。");
  }
  if (action === "release") {
    if (phase === "activation") throw new CoordinatorError("配信結果の照合が必要です。");
    return { ...state, reservation: null };
  }
  if (["code", "official-sync"].includes(reservation.kind) && ["bind-target", "bind-proposal"].includes(action)) throw new CoordinatorError("専用更新の予約を下書き更新に使用できません。");
  if (action === "bind-target" && phase === "reserved") {
    const target = input["draft-target-id"];
    if (typeof target !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(target)) throw new CoordinatorError("公開対象IDが不正です。", 400);
    if (reservation["draft-target-id"] && reservation["draft-target-id"] !== target) throw new CoordinatorError("予約済み公開対象が変更されています。");
    return { ...state, reservation: { ...reservation, "draft-target-id": target } };
  }
  if (action === "bind-proposal" && phase === "reserved") {
    const digest = input["proposal-digest"];
    if (typeof digest !== "string" || !hasCanonicalSha256Hex(digest)) throw new CoordinatorError("大会申請のハッシュが不正です。", 400);
    if (reservation["proposal-digest"]) {
      if (reservation["proposal-digest"] !== digest) throw new CoordinatorError("予約済み大会申請が変更されています。");
      return state;
    }
    return { ...state, reservation: { ...reservation, "proposal-digest": digest, "submitted-at": new Date(now).toISOString() } };
  }
  if (action === "start-upload" && phase === "reserved") {
    return { ...state, reservation: { ...reservation, phase: "upload", "expires-at": now + LEASE_MS } };
  }
  if (action === "prepare" && phase === "upload") {
    const prepared = input.prepared;
    const valid = typeof prepared?.versionId === "string" && hasStandardUuid(prepared.versionId)
      && prepared.versionId !== state.active.versionId
      && prepared.previousVersionId === state.active.versionId
      && prepared.previousDeploymentId === state.active.deploymentId
      && typeof input["catalog-digest"] === "string" && hasCanonicalSha256Hex(input["catalog-digest"]);
    const keepsCatalog = reservation.kind !== "code" || input["catalog-digest"] === state["catalog-digest"];
    const matchesSync = reservation.kind !== "official-sync" || input["catalog-digest"] === reservation["next-catalog-digest"];
    if (!valid || !keepsCatalog || !matchesSync) throw new CoordinatorError("準備済み配信版の基準が一致しません。");
    const checkpoint = { versionId: prepared.versionId, previousVersionId: prepared.previousVersionId,
      previousDeploymentId: prepared.previousDeploymentId };
    return { ...state, reservation: { ...reservation, phase: "activation-ready",
      prepared: checkpoint, "catalog-digest": input["catalog-digest"], "expires-at": now + LEASE_MS } };
  }
  if (action === "begin-activation" && phase === "activation-ready") {
    // 外部POSTの直前に永続化し、以後は時間切れだけでは解除しません。
    return { ...state, reservation: { ...reservation, phase: "activation", "expires-at": null } };
  }
  if (action === "complete" && phase === "activation") {
    const matches = validVersion(input.active) && input.active.versionId === reservation.prepared.versionId;
    if (!matches) throw new CoordinatorError("実際の配信版が準備済み版と一致しません。");
    // コードだけ更新した場合は、公開番号・成功記録・データハッシュを変更しません。
    if (reservation.kind === "code") return { ...state, active: input.active, reservation: null,
      "last-code-receipt": { owner: reservation.owner, token: reservation.token, revision: state.revision,
        active: input.active, "catalog-digest": state["catalog-digest"] } };
    // 同期の成功記録は通常下書きの成功記録に混ぜません。
    if (reservation.kind === "official-sync") return { ...state, revision: state.revision + 1, active: input.active, reservation: null,
      "catalog-digest": reservation["catalog-digest"], "last-official-sync-receipt": { owner: reservation.owner,
        token: reservation.token, revision: state.revision + 1, active: input.active,
        "catalog-digest": reservation["catalog-digest"], "source-digest": reservation["source-digest"] } };
    return { revision: state.revision + 1, active: input.active, reservation: null,
      ...(state["last-code-receipt"] ? { "last-code-receipt": state["last-code-receipt"] } : {}),
      ...(state["last-official-sync-receipt"] ? { "last-official-sync-receipt": state["last-official-sync-receipt"] } : {}),
      "catalog-digest": reservation["catalog-digest"],
      "last-receipt": { owner: reservation.owner, token: reservation.token, revision: state.revision + 1,
        ...(reservation["draft-target-id"] ? { "draft-target-id": reservation["draft-target-id"] } : {}) } };
  }
  throw new CoordinatorError("現在の公開段階では実行できません。");
}

/** トランザクション内では小さな状態の読書きだけを実行し、外部通信は行いません。 */
export function transitionPublication(state, action, input, now = Date.now()) {
  if (action === "initialize") return initialize(state, input);
  // 正式Firebaseから直接配備した初回版は未登録の場合だけ確定します。
  if (action === "initialize-official") {
    if (state) throw new CoordinatorError("初回公開状態は既に登録済みです。");
    if (input.revision !== 1 || !hasCanonicalSha256Hex(input["catalog-digest"] ?? "")) throw new CoordinatorError("初回公開状態が不正です。", 400);
    return initialize(state, input);
  }
  if (action === "status") return state ?? null;
  if (!state) throw new CoordinatorError("公開状態が初期化されていません。", 503);
  if (action === "reserve") return reserve(state, input, now);
  if (action === "reserve-code") return reserve(state, input, now, "code");
  if (action === "reserve-auth") return reserve(state, input, now, "auth");
  if (action === "reserve-official-sync") return reserve(state, input, now, "official-sync");
  if (action === "release-reserved") {
    const reservation = state.reservation;
    if (!reservation || isExpired(reservation, now)) return state;
    if (["auth", "official-sync"].includes(reservation.kind) || reservation.owner !== input.owner || reservation.token !== input.token || reservation.phase !== "reserved") {
      throw new CoordinatorError("実行中の公開予約は解除できません。");
    }
    return { ...state, reservation: null };
  }
  return advance(state, action, input, now);
}

/** SQLite-backed Durable Object。外部へルーティングせず、Worker bindingからのみ使用します。 */
export class PublicationCoordinator {
  constructor(ctx) {
    this.storage = ctx.storage;
  }

  async fetch(request) {
    try {
      if (request.method !== "POST") throw new CoordinatorError("内部操作が不正です。", 405);
      const { action, input = {} } = await request.json();
      const allowed = ["initialize", "initialize-official", "status", "status-for-owner", "reserve", "reserve-code", "reserve-auth", "reserve-official-sync", "start-auth-commit", "release-auth", "release", "release-reserved", "bind-target", "bind-proposal", "start-upload", "prepare", "begin-activation", "complete"];
      if (!allowed.includes(action)) throw new CoordinatorError("内部操作が不正です。", 400);
      const state = await this.storage.transaction(async txn => {
        const previous = await txn.get(STATE_KEY);
        // 管理者ごとの直近確定記録は独立キーに保持し、他の投稿で消さない。
        if (action === "status-for-owner") {
          if (!validOwner(input.owner)) throw new CoordinatorError("利用者が不正です。", 400);
          const receipt = await txn.get("receipt:" + input.owner);
          return { state: previous ?? null, receipt: receipt ?? null };
        }
        const next = transitionPublication(previous, action, input);
        if (action !== "status" && next !== previous) await txn.put(STATE_KEY, next);
        if (action === "complete" && !["code", "official-sync"].includes(previous?.reservation?.kind) && next["last-receipt"]?.["draft-target-id"]) {
          const receipt = next["last-receipt"];
          await txn.put("receipt:" + receipt.owner, receipt);
        }
        return next;
      });
      return Response.json(state);
    } catch (error) {
      if (error instanceof CoordinatorError) return Response.json({ error: error.message }, { status: error.status });
      return Response.json({ error: "公開状態を更新できません。" }, { status: 503 });
    }
  }
}

/** 一つの配信先につき常に同じDOを取得します。ユーザーごとには分けません。 */
export async function callPublicationCoordinator(namespace, action, input = {}) {
  if (!namespace) throw new CoordinatorError("公開制御の設定が不足しています。", 503);
  const stub = namespace.get(namespace.idFromName(COORDINATOR_NAME));
  const response = await stub.fetch("https://publication-coordinator.internal/transition", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, input }),
  });
  if (response.ok) return response.json();
  // 内部障害の非JSON応答を、利用者のJSON構文エラー（400）に変換しない。
  const result = await response.json().catch(() => null);
  const message = typeof result?.error === "string" && result.error.trim()
    ? result.error
    : "公開制御のエラー内容を取得できません。";
  throw new CoordinatorError(message, response.status);
}

/** 読み取り専用。公開可否の判定は変えず、通信例外の内部文言だけを固定します。 */
export async function readPublicationCoordinatorStatus(namespace, ownerContext) {
  try {
    return ownerContext === undefined
      ? await callPublicationCoordinator(namespace, "status")
      : await callPublicationCoordinator(namespace, "status-for-owner", ownerContext);
  } catch (error) {
    if (!(error instanceof Error) || error instanceof SyntaxError || error instanceof CoordinatorError) throw error;
    throw new CoordinatorError("公開状態を取得できません。", legacyWorkerErrorStatus(error));
  }
}
