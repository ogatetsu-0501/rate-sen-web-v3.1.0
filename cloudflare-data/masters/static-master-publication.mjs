import { PublicWorkerError, assertGlobalPublisher, PublicationRequestError } from "../publication/publication-errors.mjs";
import { appendParts } from "./part-additions.mjs";
import { readStaticJson, publishStaticUpdate } from "../publication/static-update.mjs";
import { openAdminAsset, sealAdminAsset } from "../admin/static-admin-crypto.mjs";
import { readCatalogAsset } from "../storage/static-data-catalog.mjs";
import { ADMIN_PLAYERS_PATH, loadStaticPlayerOriginals, buildStaticPlayerMaster, assertStaticPlayerMaster, matchesStaticPlayerBase } from "../players/static-player-master.mjs";
import { createInitialRatingState } from "../../packages/shared/src/initial-rating-state.mjs";
import { publicPlayerName } from "../../packages/shared/src/public-player-name.mjs";
import { validStates, validateRatingHistory } from "../rating/rating-history-validation.mjs";

const STATE_PATH = "/data/admin/publication-state.json";
const PLAYERS_PATH = "/data/players.json";
const PARTS_PATH = "/data/parts.json";
const RATING_PATH = "/data/rating-state.json";
const HISTORY_PATH = "/data/admin/rating-history.json";
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const PROTECTED_PLAYER_FIELDS = ["management-id", "created-by-uid", "created-at", "is-rating-participant",
  "login-id", "firebase-uid", "is-login-enabled"];

/** 原本から未完成ベイも含めて使用済みパーツIDを抽出します。統計用入力だけでは代用できません。 */
export function collectUsedPartIds(tournament) {
  const ids = new Set();
  for (const beys of Object.values(tournament["bey-entries"] ?? {})) {
    if (!Array.isArray(beys)) throw new PublicWorkerError("ベイ登録の形式が不正です。");
    for (const bey of beys) {
      if (!Array.isArray(bey?.parts) || !bey.parts.every(part => typeof part === "string")) throw new PublicWorkerError("ベイ登録の形式が不正です。");
      for (const part of bey.parts) if (part) ids.add(part);
    }
  }
  return Array.from(ids).sort();
}

export async function readAdminJson(env, catalog, path, keys) {
  const { text } = await readCatalogAsset(env.STATIC_ASSETS, catalog, path);
  return openAdminAsset(path, text, keys);
}

/** 管理用要約と静的原本の参照を照合し、パーツ追加・選手追加に原本全件読取りを不要にします。 */
export async function readMasterState(env, catalog, keys) {
  const state = await readAdminJson(env, catalog, STATE_PATH, keys);
  const entries = state?.["snapshot-catalog"];
  const attributes = state?.["calculation-players"];
  const paths = Object.keys(catalog.manifest).filter(path => path.startsWith("/data/admin/tournaments/"));
  const valid = state?.version === 1 && Array.isArray(entries) && Array.isArray(attributes)
    && entries.length === paths.length && new Set(entries.map(entry => entry?.path)).size === paths.length
    && entries.every(entry => {
      const id = entry?.tournament?.["tournament-id"];
      return typeof id === "string" && ID.test(id)
        && entry.path === "/data/admin/tournaments/" + id + ".json" && Object.hasOwn(catalog.manifest, entry.path)
        && Array.isArray(entry.tournament["participant-ids"])
        && Array.isArray(entry["used-part-ids"]) && entry["used-part-ids"].every(part => typeof part === "string");
    });
  const retired = state?.["retired-player-ids"] ?? [];
  if (!valid || !Array.isArray(retired) || !retired.every(id => typeof id === "string" && ID.test(id))
    || new Set(retired).size !== retired.length || attributes.some(player => retired.includes(player["management-id"]))) {
    throw new PublicationRequestError("確定済み大会・選手の要約が不正です。", 503);
  }
  return state;
}

function validateInput(input, fields) {
  const revision = input?.["expected-revision"];
  const valid = Number.isSafeInteger(revision) && revision >= 1
    && Object.keys(input).every(field => fields.includes(field));
  if (!valid) throw new PublicationRequestError("マスター更新の入力が不正です。");
  return revision;
}

/** パーツの追加のみ。使用済みIDの再利用は拒否し、既存統計を変更しません。 */
export async function publishStaticParts(env, admin, input, keys, operations) {
  assertGlobalPublisher(admin);
  const revision = validateInput(input, ["expected-revision", "draft-token", "additions"]);
  return publishStaticUpdate(env, admin.uid, input["draft-token"], revision, async catalog => {
    const state = await readMasterState(env, catalog, keys);
    const previous = await readStaticJson(env.STATIC_ASSETS, catalog, PARTS_PATH);
    const { categories, parts, newIds } = appendParts(previous, input.additions);
    const conflicts = state["snapshot-catalog"].some(entry => entry["used-part-ids"].some(id => newIds.has(id)));
    if (conflicts) throw new PublicationRequestError("既存大会で使用されたIDの追加には統計の更新が必要です。", 409);
    const next = { version: 1, "updated-at": new Date().toISOString(), categories, parts };
    return { changes: { [PARTS_PATH]: JSON.stringify(next) }, value: next };
  }, operations, "master");
}

/** 選手の独立公開は追加と表示情報の変更だけ。計算属性・所有権・認証情報の変更は別の操作にします。 */
export async function publishStaticPlayer(env, admin, input, keys, loadPlayer, isAddition, operations) {
  if (!admin.uid || !["admin", "super-admin"].includes(admin.role)) throw new PublicationRequestError("選手の編集権限がありません。", 403);
  const revision = validateInput(input, ["expected-revision", "draft-token", "player-id"]);
  const id = input["player-id"];
  if (typeof id !== "string" || !ID.test(id)) throw new PublicationRequestError("選手IDが不正です。");
  return publishStaticUpdate(env, admin.uid, input["draft-token"], revision, async catalog => {
    const state = await readMasterState(env, catalog, keys);
    const previous = await readStaticJson(env.STATIC_ASSETS, catalog, PLAYERS_PATH);
    const originals = await loadStaticPlayerOriginals(env.STATIC_ASSETS, catalog, keys);
    const attributes = state["calculation-players"];
    // 既存確定データの整合性を確認してから、対象の1件だけを更新します。
    assertStaticPlayerMaster(previous, attributes, originals);
    const existing = originals.find(player => player["management-id"] === id);
    if (isAddition ? !!existing : !existing) throw new PublicationRequestError("選手の追加・表示更新の対象が一致しません。", 409);
    const draft = await loadPlayer(id);
    const player = draft?.player;
    const canEdit = admin.role === "super-admin" || (player?.["created-by-uid"] === admin.uid
      && (!existing || existing["created-by-uid"] === admin.uid));
    if (!canEdit) throw new PublicationRequestError("この選手の編集権限がありません。", 403);
    if (draft?.token !== input["draft-token"] || player?.["management-id"] !== id) {
      throw new PublicationRequestError("固定下書きと公開トークンが一致しません。", 409);
    }
    if (!matchesStaticPlayerBase(existing, draft["base-player-key"])) {
      throw new PublicationRequestError("確定選手が下書き保存時から変更されています。", 409);
    }
    if (existing && PROTECTED_PLAYER_FIELDS.some(field => existing[field] !== player[field])) {
      throw new PublicationRequestError("計算属性・所有者・ログイン設定の変更は独立公開の対象外です。", 409);
    }
    if (isAddition && (player["created-by-uid"] !== admin.uid || !!player["login-id"] || !!player["firebase-uid"])) {
      throw new PublicationRequestError("新規選手の作成者または認証情報が不正です。");
    }
    const entry = { "player-id": id, "public-name": publicPlayerName(player), "is-active": player["is-active"] };
    const nextPlayers = isAddition ? previous.players.concat(entry)
      : previous.players.map(item => item["player-id"] === id ? entry : item);
    const nextOriginals = isAddition ? originals.concat(player)
      : originals.map(item => item["management-id"] === id ? player : item);
    const nextAttributes = isAddition ? attributes.concat({
      "management-id": id, "created-at": player["created-at"], "is-rating-participant": player["is-rating-participant"],
    }) : attributes;
    const timestamp = new Date().toISOString();
    const next = { version: 1, "generated-at": timestamp, players: nextPlayers };
    const changes = {
      [PLAYERS_PATH]: JSON.stringify(next),
      [ADMIN_PLAYERS_PATH]: await buildStaticPlayerMaster(next, nextAttributes, nextOriginals, keys),
    };
    if (isAddition) {
      const rating = await readStaticJson(env.STATIC_ASSETS, catalog, RATING_PATH);
      const history = await readAdminJson(env, catalog, HISTORY_PATH, keys);
      if (!validStates(rating?.players) || history?.version !== 1 || !Array.isArray(history.checkpoints)
        || history.checkpoints.some(checkpoint => !validStates(checkpoint.players))) throw new PublicationRequestError("確定レート履歴が不足しています。", 503);
      const used = (state["retired-player-ids"] ?? []).includes(id) || Object.hasOwn(rating.players, id)
        || history.checkpoints.some(checkpoint => Object.hasOwn(checkpoint.players, id))
        || state["snapshot-catalog"].some(item => item.tournament["participant-ids"].includes(id));
      if (used) throw new PublicationRequestError("使用済み選手IDを新規登録できません。", 409);
      changes[STATE_PATH] = await sealAdminAsset(STATE_PATH, { ...state, "calculation-players": nextAttributes }, keys);
      if (player["is-rating-participant"]) {
        Object.defineProperty(rating.players, id, { value: createInitialRatingState(), enumerable: true });
        changes[RATING_PATH] = JSON.stringify({ ...rating, "updated-at": timestamp });
      }
    }
    return { changes, value: entry };
  }, operations, id);
}

/** 一度も大会に参加していない選手だけを同一公開版から削除。採番履歴と他の全選手を維持します。 */
export async function deleteStaticPlayer(env, admin, input, keys, loadPlayer, readAuth, operations) {
  if (!admin.uid || !["admin", "super-admin"].includes(admin.role)) throw new PublicationRequestError("選手の編集権限がありません。", 403);
  const revision = validateInput(input, ["expected-revision", "draft-token", "player-id"]);
  const id = input["player-id"];
  if (typeof id !== "string" || !ID.test(id)) throw new PublicationRequestError("選手IDが不正です。");
  return publishStaticUpdate(env, admin.uid, input["draft-token"], revision, async catalog => {
    const state = await readMasterState(env, catalog, keys);
    const previous = await readStaticJson(env.STATIC_ASSETS, catalog, PLAYERS_PATH);
    const originals = await loadStaticPlayerOriginals(env.STATIC_ASSETS, catalog, keys);
    const attributes = state["calculation-players"];
    assertStaticPlayerMaster(previous, attributes, originals);
    const existing = originals.find(player => player["management-id"] === id);
    if (!existing) throw new PublicationRequestError("確定選手がありません。", 409);
    if (admin.role !== "super-admin" && existing["created-by-uid"] !== admin.uid) {
      throw new PublicationRequestError("この選手の編集権限がありません。", 403);
    }
    const draft = await loadPlayer(id);
    if (draft?.player !== null || draft.token !== input["draft-token"] || !matchesStaticPlayerBase(existing, draft["base-player-key"])) {
      throw new PublicationRequestError("固定済み削除下書きと確定選手が一致しません。", 409);
    }
    const index = await readStaticJson(env.STATIC_ASSETS, catalog, "/data/tournaments/index.json");
    const summaries = state["snapshot-catalog"].map(item => item.tournament);
    if (!Array.isArray(index.tournaments) || index["publish-revision"] !== catalog.revision
      || index.tournaments.length !== summaries.length
      || new Set(index.tournaments.map(item => item["tournament-id"])).size !== summaries.length
      || summaries.some(summary => {
        const entry = index.tournaments.find(item => item["tournament-id"] === summary["tournament-id"]);
        return !entry || !Array.isArray(entry["participant-ids"]) || JSON.stringify(entry["participant-ids"]) !== JSON.stringify(summary["participant-ids"]);
      })) throw new PublicationRequestError("大会一覧と管理用要約が一致しません。", 503);
    if (summaries.some(tournament => tournament["participant-ids"].includes(id))) {
      throw new PublicationRequestError("過去大会への参加履歴がある選手は削除できません。", 409);
    }
    // 実際の認証原本を確認。静的原本v2の空欄だけで未発行とは判断しません。
    const verifyAuth = async () => {
      const auth = await readAuth(catalog, id);
      if (existing["login-id"] || existing["firebase-uid"] || auth?.auth?.["login-id"] || auth?.auth?.["firebase-uid"]) {
        throw new PublicationRequestError("ログイン登録済みの選手は削除できません。", 409);
      }
      if (!auth || auth.revision !== catalog.revision || auth["player-id"] !== id || auth.auth === undefined) {
        throw new PublicationRequestError("選手の認証設定を確認できません。", 503);
      }
    };
    await verifyAuth();
    const rating = await readStaticJson(env.STATIC_ASSETS, catalog, RATING_PATH);
    const history = await readAdminJson(env, catalog, HISTORY_PATH, keys);
    if (!validStates(rating?.players) || history?.version !== 1 || !Array.isArray(history.checkpoints)
      || history.checkpoints.some(checkpoint => !validStates(checkpoint.players))) {
      throw new PublicationRequestError("確定レート履歴が不足しています。", 503);
    }
    validateRatingHistory(history, summaries.map(tournament => ({ tournament })));
    const initial = createInitialRatingState();
    const isUnused = state => !state || (state.rating === initial.rating && state.deviation === initial.deviation && state.volatility === initial.volatility
      && !state["last-participated-on"] && Object.keys(state).every(key => ["rating", "deviation", "volatility", "last-participated-on"].includes(key)));
    if (!isUnused(rating.players[id]) || history.checkpoints.some(checkpoint => !isUnused(checkpoint.players[id]))) {
      throw new PublicationRequestError("確定レート履歴がある選手は削除できません。", 409);
    }
    const without = records => records.filter(record => record["management-id"] !== id);
    const nextOriginals = without(originals);
    const nextAttributes = without(attributes);
    const timestamp = new Date().toISOString();
    const next = { ...previous, "generated-at": timestamp, players: previous.players.filter(player => player["player-id"] !== id) };
    const changes = {
      [PLAYERS_PATH]: JSON.stringify(next),
      [ADMIN_PLAYERS_PATH]: await buildStaticPlayerMaster(next, nextAttributes, nextOriginals, keys),
      [STATE_PATH]: await sealAdminAsset(STATE_PATH, { ...state, "calculation-players": nextAttributes,
        "retired-player-ids": [...(state["retired-player-ids"] ?? []), id] }, keys),
    };
    if (Object.hasOwn(rating.players, id)) {
      delete rating.players[id];
      changes[RATING_PATH] = JSON.stringify({ ...rating, "updated-at": timestamp });
    }
    if (history.checkpoints.some(checkpoint => Object.hasOwn(checkpoint.players, id))) {
      for (const checkpoint of history.checkpoints) delete checkpoint.players[id];
      changes[HISTORY_PATH] = await sealAdminAsset(HISTORY_PATH, history, keys);
    }
    // 削除後もIDを再採番しない。古い下書きで別人の履歴を混ぜない。
    const floor = index["player-id-floor"] ?? 0;
    if (!Number.isSafeInteger(floor) || floor < 0) throw new PublicationRequestError("選手採番基準が不正です。", 503);
    const numericId = /^\d+$/.test(id) ? Number(id) : 0;
    if (!Number.isSafeInteger(numericId)) throw new PublicationRequestError("選手IDが不正です。");
    return { changes, value: { "player-id": id }, playerIdFloor: Math.max(floor, numericId),
      // 公開予約による排他の下で、実際の切替直前にも認証原本を確認します。
      verifyBeforeActivation: verifyAuth };
  }, operations, id);
}
