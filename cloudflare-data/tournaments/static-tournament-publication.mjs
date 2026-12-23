import { hasStandardUuid } from "../../packages/shared/src/uuid-format.mjs";
import { sha256Hex } from "../../packages/shared/src/sha256-hex.mjs";
import { mergeProposal, calculationRange } from "./tournament-proposal-validation.mjs";
import { selectStates, readRatingUpdates, assertBrowserCommit, readBrowserStatisticsInputs } from "./tournament-commit-validation.mjs";
import { readAdminJson, readMasterState, collectUsedPartIds } from "../masters/static-master-publication.mjs";
import { readStaticJson, staticDeploymentConfig } from "../publication/static-update.mjs";
import { readPublicationCatalog, prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { reserveStaticPublication, runStaticPublication } from "../publication/static-publication-runner.mjs";
import { callPublicationCoordinator, CoordinatorError } from "../publication/static-publication-coordinator.mjs";
import { sealAdminAsset } from "../admin/static-admin-crypto.mjs";
import { withAdminReadAssetErrorMessage } from "../admin/static-admin-asset-read.mjs";
import { validateTournamentSnapshot } from "./validate.mjs";
import { validateRatingHistory } from "../rating/rating-history-validation.mjs";
import { snapshotCatalogEntry } from "./snapshot-catalog.mjs";
import { acceptPreparedTournamentAsset, buildTournamentIndexEntry } from "../storage/build-public-files.mjs";
import { planStatisticsUpdate, resolveStatisticsUpdate } from "../statistics/statistics-delta.mjs";
import { PublicationRequestError } from "../publication/publication-errors.mjs";

const INDEX = "/data/tournaments/index.json";
const RATING = "/data/rating-state.json";
const STATISTICS = "/data/statistics.json";
const STATE = "/data/admin/publication-state.json";
const HISTORY = "/data/admin/rating-history.json";
const ID = /^[a-zA-Z0-9_-]{1,128}$/;

/** 同じ申請だけを再送可能にするため、原本の代わりにハッシュを保持します。 */
async function proposalDigest(payload) {
  return sha256Hex(new TextEncoder().encode(JSON.stringify(payload)));
}

function validateProposal(admin, payload) {
  const revision = payload?.["expected-revision"];
  const targetRevision = payload?.["expected-tournament-revision"];
  const token = payload?.["draft-token"];
  const id = payload?.tournament?.["tournament-id"];
  const valid = !!admin.uid && ["admin", "super-admin"].includes(admin.role)
    && Number.isSafeInteger(revision) && revision >= 1 && Number.isSafeInteger(targetRevision) && targetRevision >= 0
    && typeof token === "string" && hasStandardUuid(token) && typeof id === "string" && ID.test(id)
    && payload.tournament.revision === targetRevision + 1
    && Object.keys(payload).every(field => ["expected-revision", "expected-tournament-revision", "draft-token", "tournament", "matches"].includes(field));
  if (!valid) throw new PublicationRequestError("大会変更申請が不正です。");
  validateTournamentSnapshot({ version: 2, tournament: payload.tournament, matches: payload.matches });
  return revision;
}

async function confirmedBase(env, revision) {
  const state = await callPublicationCoordinator(env.PUBLICATION_COORDINATOR, "status");
  if (!state?.["catalog-digest"] || state.revision !== revision || state.reservation?.phase === "activation") {
    throw new CoordinatorError("最新の確定公開版を確認してください。");
  }
  return { state, catalog: await readPublicationCatalog(env.STATIC_ASSETS, state) };
}

/** 大会計算の元データを読む間だけ、静的配信の通信失敗から内部文言を除く。 */
function calculationReadEnv(env) {
  return { STATIC_ASSETS: withAdminReadAssetErrorMessage(env.STATIC_ASSETS, "大会の計算に必要な確定データを読み取れません。") };
}

/** 原本要約から再計算範囲を決め、その範囲だけ復号します。 */
async function buildScope(env, catalog, admin, proposal, keys) {
  const readEnv = calculationReadEnv(env);
  const storage = await readMasterState(readEnv, catalog, keys);
  const history = await readAdminJson(readEnv, catalog, HISTORY, keys);
  const index = await readStaticJson(readEnv.STATIC_ASSETS, catalog, INDEX);
  const masters = {
    players: await readStaticJson(readEnv.STATIC_ASSETS, catalog, "/data/players.json"),
    parts: await readStaticJson(readEnv.STATIC_ASSETS, catalog, "/data/parts.json"),
    notices: await readStaticJson(readEnv.STATIC_ASSETS, catalog, "/data/notices.json"),
  };
  // 読取は共通ハッシュ検証を通す。統計差分計画にはJSON文字列を使用します。
  const statistics = await readStaticJson(readEnv.STATIC_ASSETS, catalog, STATISTICS);
  const attributes = storage["calculation-players"];
  const ids = new Set(attributes.map(player => player["management-id"]));
  const entries = storage["snapshot-catalog"];
  const indexById = new Map(index.tournaments.map(entry => [entry["tournament-id"], entry]));
  const valid = index["publish-revision"] === catalog.revision && indexById.size === entries.length
    && index.tournaments.length === entries.length && Array.isArray(masters.players.players)
    && ids.size === attributes.length && ids.size === masters.players.players.length
    && attributes.every(player => typeof player["is-rating-participant"] === "boolean" && Number.isFinite(Date.parse(player["created-at"])))
    && masters.players.players.every(player => ids.has(player["player-id"]))
    && entries.every(entry => {
      const t = entry.tournament;
      const published = indexById.get(t["tournament-id"]);
      const stat = entry["statistics-input"];
      return !!published && published["held-on"] === t["held-on"] && Object.hasOwn(catalog.manifest, published["asset-path"])
        && stat?.version === 1 && stat["tournament-id"] === t["tournament-id"] && stat.revision === t.revision
        && stat["held-on"] === t["held-on"] && stat["created-at"] === t["created-at"];
    });
  if (!valid) throw new PublicationRequestError("確定済み計算入力が不正です。", 503);
  const originals = new Map(entries.map(entry => [entry.tournament["tournament-id"], {
    id: entry.path, summary: entry, snapshot: { tournament: entry.tournament, matches: [] },
  }]));
  validateRatingHistory(history, Array.from(originals.values(), entry => entry.snapshot));
  const merged = mergeProposal(originals, proposal, admin);
  const range = calculationRange(merged.bundles, history);
  const updateIds = new Set(range["recalculated-tournament-ids"]);
  if (!updateIds.has(merged.tournamentId)) throw new PublicationRequestError("再計算対象の大会が不足しています。", 503);
  for (const id of updateIds) {
    const original = originals.get(id);
    if (!original) continue;
    const snapshot = await readAdminJson(readEnv, catalog, original.id, keys);
    validateTournamentSnapshot(snapshot);
    const summary = snapshotCatalogEntry(original.id, snapshot.tournament).tournament;
    const matches = snapshot.version === 2 && JSON.stringify(summary) === JSON.stringify(original.summary.tournament);
    if (!matches) throw new PublicationRequestError("大会要約と原本が一致しません。", 503);
    originals.set(id, { ...original, snapshot });
  }
  const full = mergeProposal(originals, proposal, admin);
  if (full.bundles.some(bundle => bundle.tournament["participant-ids"].some(id => !ids.has(id)))) {
    throw new PublicationRequestError("未登録の参加者がいます。");
  }
  const plan = planStatisticsUpdate({ files: { [STATISTICS]: JSON.stringify(statistics) },
    "statistics-reuse-version": storage["statistics-reuse-version"] },
    Array.from(originals.values(), entry => entry.snapshot.tournament), full.bundles.map(bundle => bundle.tournament), full.tournamentId);
  return {
    ...range, revision: catalog.revision, proposalId: proposal["draft-token"], tournamentId: full.tournamentId,
    bundles: full.bundles, masters, settings: statistics.settings,
    "calculation-players": attributes, "rating-replay-history": history,
    "storage-base": { originals, index, statisticsPlan: plan, playerAddedRevisions: {}, isCompact: true },
    storage,
  };
}

/** @returns {import("../../packages/shared/src/types/static-tournament-api.ts").StaticTournamentCalculationResponse} */
function browserScope(scope) {
  const updated = new Set(scope["recalculated-tournament-ids"]);
  const { storage, "storage-base": base, ...response } = scope;
  return {
    ...response,
    bundles: scope.bundles.filter(bundle => updated.has(bundle.tournament["tournament-id"])),
    "rating-prefix": scope.bundles.filter(bundle => !updated.has(bundle.tournament["tournament-id"])).map(({ tournament: t }) => ({
      "tournament-id": t["tournament-id"], "held-on": t["held-on"], "created-at": t["created-at"], revision: t.revision,
      "participant-ids": t["participant-ids"], "finalized-at": base.originals.get(t["tournament-id"]).summary["statistics-input"]["finalized-at"],
    })),
    "statistics-input-mode": "browser-v1", "asset-format": "static-v1",
    "statistics-inputs": scope.bundles.filter(bundle => bundle.tournament["tournament-id"] !== scope.tournamentId)
      .map(bundle => base.originals.get(bundle.tournament["tournament-id"]).summary["statistics-input"]),
    ...(base.statisticsPlan.canReuse ? { "statistics-delta-plan": base.statisticsPlan.selection } : {}),
  };
}

function trustedProposal(payload, reservation) {
  return { ...payload, "submitted-at": reservation["submitted-at"] };
}

/** 予約・申請ハッシュを固定し、計算入力をブラウザへ返します。正常要求の型は入口のJSON検証を置き換えません。
 * @param {import("../../packages/shared/src/types/static-tournament-api.ts").StaticTournamentRequest} payload
 */
export async function loadStaticTournamentCalculation(env, admin, payload, keys, operations) {
  const revision = validateProposal(admin, payload);
  const { catalog } = await confirmedBase(env, revision);
  const namespace = env.PUBLICATION_COORDINATOR;
  // 権限・対象版を予約前にも検証し、無権限の申請でロックを取らないようにする。
  const digest = await proposalDigest(payload);
  const storage = await readMasterState(calculationReadEnv(env), catalog, keys);
  const summaries = new Map(storage["snapshot-catalog"].map(entry => [entry.tournament["tournament-id"], {
    snapshot: { tournament: entry.tournament, matches: [] },
  }]));
  mergeProposal(summaries, { ...payload, "submitted-at": new Date().toISOString() }, admin);
  const reserved = await reserveStaticPublication(namespace, staticDeploymentConfig(env), admin.uid, payload["draft-token"], revision, operations);
  const state = await callPublicationCoordinator(namespace, "bind-proposal", {
    owner: admin.uid, fence: reserved.reservation.fence, "proposal-digest": digest,
  });
  const bound = await callPublicationCoordinator(namespace, "bind-target", {
    owner: admin.uid, fence: state.reservation.fence, "draft-target-id": payload.tournament["tournament-id"],
  });
  const scope = await buildScope(env, catalog, admin, trustedProposal(payload, bound.reservation), keys);
  return browserScope(scope);
}

/** 端末生成JSON・再計算範囲・統計入力を照合し、変更対象の原本だけを暗号化して確定します。
 * 正常要求の型は入口のJSON検証を置き換えません。
 * @param {import("../../packages/shared/src/types/static-tournament-api.ts").StaticTournamentCommitRequest["proposal"]} payload
 * @param {import("../../packages/shared/src/types/static-tournament-api.ts").StaticTournamentCommitRequest["commit"]} input
 * @returns {Promise<import("../../packages/shared/src/types/static-admin-api.ts").StaticTournamentCommitResponse>}
 */
export async function commitStaticTournament(env, admin, payload, input, keys, publicKeys, operations) {
  const revision = validateProposal(admin, payload);
  const { state, catalog } = await confirmedBase(env, revision);
  const reservation = state.reservation;
  const digest = await proposalDigest(payload);
  const valid = reservation?.phase === "reserved" && reservation.owner === admin.uid
    && reservation.token === payload["draft-token"] && reservation["proposal-digest"] === digest
    && reservation["draft-target-id"] === payload.tournament["tournament-id"]
    && reservation["expires-at"] > Date.now() && input?.["expected-revision"] === revision;
  if (!valid) throw new CoordinatorError("計算開始時の大会申請・予約と一致しません。");
  assertBrowserCommit(input);
  const scope = await buildScope(env, catalog, admin, trustedProposal(payload, reservation), keys);
  const { byId, nextCheckpoints, ratingState } = readRatingUpdates(input, scope);
  const { originals, index, statisticsPlan } = scope["storage-base"];
  const { statistics, reusable } = resolveStatisticsUpdate(input, statisticsPlan);
  const browserStatistics = readBrowserStatisticsInputs(input, scope);
  const previousHistory = scope["rating-replay-history"];
  const history = { version: 1, resets: previousHistory.resets,
    checkpoints: previousHistory.checkpoints.slice(0, scope["recalculation-start-index"]).concat(nextCheckpoints) };
  validateRatingHistory(history, scope.bundles);
  const visibleIds = new Set(scope["calculation-players"].filter(player => player["is-rating-participant"]).map(player => player["management-id"]));
  const timestamp = new Date().toISOString();
  const entries = new Map(index.tournaments.map(entry => [entry["tournament-id"], entry]));
  const summaries = new Map(scope.storage["snapshot-catalog"].map(entry => [entry.tournament["tournament-id"], entry]));
  const changes = {};
  const removed = [];
  for (const bundle of scope.bundles) {
    const id = bundle.tournament["tournament-id"];
    const update = byId.get(id);
    if (!update) continue;
    const snapshot = { version: 2, tournament: { ...bundle.tournament, "public-ratings": update["public-ratings"] },
      matches: bundle.matches, "match-rating-basis": update["match-rating-basis"] };
    validateTournamentSnapshot(snapshot);
    const publicSnapshot = { ...snapshot, tournament: { ...snapshot.tournament,
      "public-ratings": update["public-ratings"].filter(rating => visibleIds.has(rating["player-id"])) } };
    const asset = await acceptPreparedTournamentAsset(publicSnapshot, publicKeys, update["prepared-asset"], { staticFormat: true });
    if (asset.text !== JSON.stringify(asset.data)) throw new PublicationRequestError("大会JSONの形式が不正です。");
    const oldPath = entries.get(id)?.["asset-path"];
    if (oldPath && oldPath !== asset.path) removed.push(oldPath);
    changes[asset.path] = asset.text;
    const path = "/data/admin/tournaments/" + id + ".json";
    changes[path] = await sealAdminAsset(path, snapshot, keys);
    entries.set(id, buildTournamentIndexEntry(snapshot.tournament, asset.path));
    const statisticsInput = browserStatistics.get(id) ?? originals.get(id)?.summary["statistics-input"];
    if (!statisticsInput) throw new PublicationRequestError("大会統計入力が不足しています。");
    summaries.set(id, { path, tournament: snapshotCatalogEntry(path, snapshot.tournament).tournament,
      "statistics-input": statisticsInput, "used-part-ids": collectUsedPartIds(snapshot.tournament) });
  }
  const last = scope.bundles.slice().sort((a, b) => a.tournament["held-on"].localeCompare(b.tournament["held-on"])
    || a.tournament["created-at"].localeCompare(b.tournament["created-at"])
    || a.tournament["tournament-id"].localeCompare(b.tournament["tournament-id"])).at(-1);
  changes[RATING] = JSON.stringify({ version: 1, "last-tournament-id": last.tournament["tournament-id"], "updated-at": timestamp,
    players: Object.fromEntries(Object.entries(selectStates(ratingState.players)).filter(([id]) => visibleIds.has(id))) });
  changes[STATISTICS] = JSON.stringify(statistics);
  changes[INDEX] = JSON.stringify({ ...index, "publish-revision": revision + 1, "generated-at": timestamp,
    tournaments: Array.from(entries.values()).sort((a, b) => b["held-on"].localeCompare(a["held-on"]) || b["tournament-id"].localeCompare(a["tournament-id"])) });
  changes[HISTORY] = await sealAdminAsset(HISTORY, history, keys);
  changes[STATE] = await sealAdminAsset(STATE, { ...scope.storage, "snapshot-catalog": Array.from(summaries.values()),
    "statistics-reuse-version": reusable ? 1 : null }, keys);
  const prepared = await prepareStaticCatalog(env.STATIC_ASSETS, catalog, revision + 1, changes, removed);
  const result = await runStaticPublication(env.PUBLICATION_COORDINATOR, staticDeploymentConfig(env), reservation, prepared, operations);
  return { revision: result.revision, status: "published", "published-revision": result.revision };
}
