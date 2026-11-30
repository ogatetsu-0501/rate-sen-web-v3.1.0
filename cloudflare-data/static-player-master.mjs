import { publicPlayerName } from "../packages/shared/src/public-player-name.mjs";
import { sealAdminAsset, openAdminAsset } from "./static-admin-crypto.mjs";
import { readCatalogAsset } from "./static-data-catalog.mjs";
import { PublicationRequestError } from "./publication-api.mjs";

export const ADMIN_PLAYERS_PATH = "/data/admin/players.json";
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const PAGE_SIZE = 200;
const FIELDS = ["management-id", "created-by-uid", "player-name", "is-anonymous", "login-id", "firebase-uid",
  "is-active", "is-rating-participant", "is-login-enabled", "created-at", "updated-at"];

function validTimestamp(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function validPlayer(player) {
  return typeof player?.["management-id"] === "string" && ID.test(player["management-id"])
    && typeof player["player-name"] === "string" && !!player["player-name"].trim()
    && (player["created-by-uid"] === undefined || typeof player["created-by-uid"] === "string")
    && ["login-id", "firebase-uid"].every(field => typeof player[field] === "string")
    && ["is-anonymous", "is-active", "is-rating-participant", "is-login-enabled"].every(field => typeof player[field] === "boolean")
    && validTimestamp(player["created-at"]) && validTimestamp(player["updated-at"])
    && Object.keys(player).every(field => FIELDS.includes(field));
}

/** Firestore原本の必要項目だけ取得し、既存の意味を保つ。未知の日時や不正な型は推測しません。 */
function decodePlayer(document) {
  const fields = document?.fields;
  const documentId = document?.name?.split("/").at(-1);
  const stringField = field => {
    const value = fields?.[field];
    if (value === undefined) return undefined;
    if (typeof value.stringValue !== "string") throw new Error("選手の文字列項目が不正です。");
    return value.stringValue;
  };
  const boolField = (field, fallback) => {
    const value = fields?.[field];
    if (value === undefined) return fallback;
    if (typeof value.booleanValue !== "boolean") throw new Error("選手の設定項目が不正です。");
    return value.booleanValue;
  };
  const active = boolField("is-active", true);
  const owner = stringField("created-by-uid");
  const player = {
    "management-id": stringField("management-id"),
    "player-name": stringField("player-name"),
    "is-anonymous": boolField("is-anonymous", false),
    "login-id": stringField("login-id") ?? stringField("user-id") ?? "",
    "firebase-uid": stringField("firebase-uid") ?? "",
    "is-active": active,
    "is-rating-participant": boolField("is-rating-participant", true),
    "is-login-enabled": boolField("is-login-enabled", active),
    "created-at": stringField("created-at"),
    "updated-at": stringField("updated-at"),
  };
  if (owner !== undefined) player["created-by-uid"] = owner;
  if (!validPlayer(player) || documentId !== player["management-id"]) throw new Error("選手原本のIDまたは必須項目が不正です。");
  return player;
}

/** 移行時だけスーパー管理者のIDトークンで全選手を取得。秘密情報・認証トークンをログに出さない。 */
export async function loadMigrationPlayers(admin, token, projectId, fetcher = fetch) {
  if (admin.role !== "super-admin") throw new PublicationRequestError("全選手の移行権限がありません。", 403);
  const endpoint = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId)
    + "/databases/(default)/documents/players";
  const query = new URLSearchParams({ pageSize: String(PAGE_SIZE), orderBy: "__name__" });
  for (const field of FIELDS.concat("user-id")) query.append("mask.fieldPaths", "`" + field + "`");
  const result = [];
  const ids = new Set();
  const cursors = new Set();
  let cursor = "";
  do {
    if (cursor) query.set("pageToken", cursor);
    const response = await fetcher(endpoint + "?" + query, {
      headers: { authorization: "Bearer " + token }, redirect: "error", cache: "no-store",
    });
    if (!response.ok) throw new PublicationRequestError("移行元の選手原本を取得できません。", 503);
    const page = await response.json();
    if (!page || (page.documents !== undefined && !Array.isArray(page.documents))) throw new Error("選手一覧の応答が不正です。");
    for (const document of page.documents ?? []) {
      const player = decodePlayer(document);
      const id = player["management-id"];
      if (ids.has(id)) throw new Error("選手原本が重複しています。");
      ids.add(id);
      result.push(player);
    }
    cursor = page.nextPageToken ?? "";
    if (typeof cursor !== "string" || cursors.has(cursor)) throw new Error("選手一覧の取得位置が不正です。");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return result;
}

/** 既存の固定下書きからFirestoreで確定済みの選手1件だけを読みます。
 * 新Static Assets経路でも認証との紐付けを維持し、未確定のブラウザ申告を採用しません。
 */
export async function loadStaticCommittedPlayer(token, projectId, id, fetcher = fetch) {
  if (typeof id !== "string" || !ID.test(id)) throw new PublicationRequestError("選手IDが不正です。");
  const url = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId)
    + "/databases/(default)/documents/players/" + encodeURIComponent(id);
  const query = new URLSearchParams();
  for (const field of FIELDS.concat("user-id", "publication-draft-token")) query.append("mask.fieldPaths", "`" + field + "`");
  const response = await fetcher(url + "?" + query, {
    headers: { authorization: "Bearer " + token }, redirect: "error", cache: "no-store",
  });
  if (!response.ok) throw new PublicationRequestError("確定選手を取得できません。", response.status === 404 ? 404 : 503);
  const document = await response.json();
  const player = decodePlayer(document);
  if (player["management-id"] !== id) throw new PublicationRequestError("確定選手のIDが一致しません。", 503);
  return { player, token: document.fields?.["publication-draft-token"]?.stringValue };
}

/** 公開名・計算属性を原本と照合し、匿名者の実名や認証属性を一般公開へ混ぜません。 */
export function assertStaticPlayerMaster(publicData, calculationPlayers, players) {
  if (!Array.isArray(publicData?.players) || !Array.isArray(calculationPlayers) || !Array.isArray(players)
    || !players.every(validPlayer)) throw new Error("移行用選手原本が不正です。");
  const byId = new Map(players.map(player => [player["management-id"], player]));
  const attributes = new Map(calculationPlayers.map(player => [player["management-id"], player]));
  const published = new Set(publicData.players.map(player => player["player-id"]));
  const valid = byId.size === players.length && attributes.size === calculationPlayers.length
    && published.size === publicData.players.length && byId.size === published.size && byId.size === attributes.size
    && publicData.players.every(entry => {
      const id = entry["player-id"];
      const player = byId.get(id);
      const calculation = attributes.get(id);
      return !!player && !!calculation
        && Object.keys(entry).every(field => ["player-id", "public-name", "is-active"].includes(field))
        && entry["public-name"] === publicPlayerName(player) && entry["is-active"] === player["is-active"]
        && calculation["created-at"] === player["created-at"]
        && calculation["is-rating-participant"] === player["is-rating-participant"];
    });
  if (!valid) throw new Error("選手の公開名・計算属性・確定原本が一致しません。");
}

/** 検証済み原本を管理専用鍵で暗号化します。 */
export async function buildStaticPlayerMaster(publicData, calculationPlayers, players, adminKeys) {
  assertStaticPlayerMaster(publicData, calculationPlayers, players);
  const ordered = players.slice().sort((a, b) => a["management-id"].localeCompare(b["management-id"]));
  return sealAdminAsset(ADMIN_PLAYERS_PATH, { version: 1, players: ordered }, adminKeys);
}

/** 管理者の選手閲覧は維持。ログイン属性は本人の担当選手とスーパー管理者に限ります。 */
export async function readStaticAdminPlayers(assets, catalog, admin, keys) {
  const canRead = !!admin.uid && ["admin", "super-admin"].includes(admin.role);
  if (!canRead) throw new PublicationRequestError("選手原本の閲覧権限がありません。", 403);
  const players = await loadStaticPlayerOriginals(assets, catalog, keys);
  const { text } = await readCatalogAsset(assets, catalog, "/data/players.json");
  const publicData = JSON.parse(text);
  const attributes = players.map(player => ({ "management-id": player["management-id"],
    "created-at": player["created-at"], "is-rating-participant": player["is-rating-participant"] }));
  assertStaticPlayerMaster(publicData, attributes, players);
  return players.map(player => {
    const canEdit = admin.role === "super-admin" || player["created-by-uid"] === admin.uid;
    if (canEdit) return player;
    // 他管理者の選手は閲覧用情報だけを返し、ログインIDとFirebase UIDを配布しない。
    const { "login-id": loginId, "firebase-uid": firebaseUid, ...visible } = player;
    return visible;
  });
}

/** Worker内部の確定原本読み取り。認証・認可を済ませた呼び出し元だけが使用します。 */
export async function loadStaticPlayerOriginals(assets, catalog, keys) {
  const { text } = await readCatalogAsset(assets, catalog, ADMIN_PLAYERS_PATH);
  const document = await openAdminAsset(ADMIN_PLAYERS_PATH, text, keys);
  if (document?.version !== 1 || !Array.isArray(document.players) || !document.players.every(validPlayer)
    || new Set(document.players.map(player => player["management-id"])).size !== document.players.length) {
    throw new PublicationRequestError("確定選手原本が不正です。", 503);
  }
  return document.players;
}
