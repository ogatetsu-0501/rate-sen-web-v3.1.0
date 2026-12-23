import { hasStandardUuid } from "../../packages/shared/src/uuid-format.mjs";
import { publicPlayerName } from "../../packages/shared/src/public-player-name.mjs";
import { withAdminReadAssetErrorMessage } from "../admin/static-admin-asset-read.mjs";
import { sealAdminAsset, openAdminAsset } from "../admin/static-admin-crypto.mjs";
import { readCatalogAsset } from "../storage/static-data-catalog.mjs";
import { PublicWorkerError, PublicationRequestError } from "../publication/publication-errors.mjs";
import { assertPlayerAuthGroups } from "../auth/player-auth-record.mjs";

export const ADMIN_PLAYERS_PATH = "/data/admin/players.json";
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const PAGE_SIZE = 200;
export const DISPLAY_FIELDS = ["management-id", "created-by-uid", "player-name", "is-anonymous",
  "is-active", "is-rating-participant", "created-at", "updated-at"];
const AUTH_FIELDS = ["login-id", "firebase-uid", "is-login-enabled"];
const FIELDS = DISPLAY_FIELDS.concat(AUTH_FIELDS);

// v2原本には認証属性を保存しません。既存画面のPlayerRecord型だけに互換用の空値を補います。
// trueは新規表示下書きの既定値であり、認証の有効性を表す値ではありません。
const DISPLAY_AUTH_DEFAULTS = Object.freeze({ "login-id": "", "firebase-uid": "", "is-login-enabled": true });

export function toStaticDisplayPlayer(player) {
  return Object.fromEntries(DISPLAY_FIELDS.filter(field => Object.hasOwn(player, field))
    .map(field => [field, player[field]]));
}

function withDisplayAuthDefaults(player) {
  return { ...player, ...DISPLAY_AUTH_DEFAULTS };
}

function validDisplayPlayer(player) {
  return !!player && Object.keys(player).every(field => DISPLAY_FIELDS.includes(field))
    && validPlayer(withDisplayAuthDefaults(player));
}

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
export function decodePlayer(document) {
  const fields = document?.fields;
  const documentId = document?.name?.split("/").at(-1);
  const stringField = field => {
    const value = fields?.[field];
    if (value === undefined) return undefined;
    if (typeof value.stringValue !== "string") throw new PublicWorkerError("選手の文字列項目が不正です。");
    return value.stringValue;
  };
  const boolField = (field, fallback) => {
    const value = fields?.[field];
    if (value === undefined) return fallback;
    if (typeof value.booleanValue !== "boolean") throw new PublicWorkerError("選手の設定項目が不正です。");
    return value.booleanValue;
  };
  const active = boolField("is-active", true);
  const owner = stringField("created-by-uid");
  const explicitLoginId = stringField("login-id");
  const loginId = explicitLoginId ?? stringField("user-id") ?? "";
  const firebaseUid = stringField("firebase-uid") ?? "";
  const hasLogin = !!loginId || !!firebaseUid;
  // 旧表示マスターの既定値を認証設定へ暗黙適用しません。
  // 現在の本人照会と初回設定は明示的な認証項目を使用するため、切替前に補正が必要です。
  if (hasLogin && (explicitLoginId === undefined || fields?.["is-login-enabled"] === undefined)) {
    throw new PublicWorkerError("ログイン設定に旧形式または有効状態の欠損があります。移行前に認証原本を確認してください。");
  }
  const player = {
    "management-id": stringField("management-id"),
    "player-name": stringField("player-name"),
    "is-anonymous": boolField("is-anonymous", false),
    "login-id": loginId,
    "firebase-uid": firebaseUid,
    "is-active": active,
    "is-rating-participant": boolField("is-rating-participant", true),
    "is-login-enabled": boolField("is-login-enabled", active),
    "created-at": stringField("created-at"),
    "updated-at": stringField("updated-at"),
  };
  if (owner !== undefined) player["created-by-uid"] = owner;
  if (!validPlayer(player) || documentId !== player["management-id"]) throw new PublicWorkerError("選手原本のIDまたは必須項目が不正です。");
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
    if (!page || (page.documents !== undefined && !Array.isArray(page.documents))) throw new PublicWorkerError("選手一覧の応答が不正です。");
    for (const document of page.documents ?? []) {
      const player = decodePlayer(document);
      const id = player["management-id"];
      if (ids.has(id)) throw new PublicWorkerError("選手原本が重複しています。");
      ids.add(id);
      result.push(player);
    }
    cursor = page.nextPageToken ?? "";
    if (typeof cursor !== "string" || cursors.has(cursor)) throw new PublicWorkerError("選手一覧の取得位置が不正です。");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  // ページをまたぐ共有ログインの衝突も、全件取得後にまとめて検査します。
  assertPlayerAuthGroups(result);
  return result;
}

/** 固定済み下書きだけを本人のFirebaseトークンで取得します。playersには書き込みません。 */
export async function loadStaticPlayerDraft(admin, token, projectId, id, draftToken, revision, fetcher = fetch, allowDelete = false) {
  const valid = typeof admin.uid === "string" && ID.test(admin.uid) && ["admin", "super-admin"].includes(admin.role)
    && typeof id === "string" && ID.test(id) && typeof draftToken === "string"
    && hasStandardUuid(draftToken)
    && Number.isSafeInteger(revision) && revision >= 1;
  if (!valid) throw new PublicationRequestError("選手の下書き取得条件が不正です。");
  const documentPath = "projects/" + projectId + "/databases/(default)/documents/workspace-drafts/" + admin.uid;
  const url = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId)
    + "/databases/(default)/documents/workspace-drafts/" + encodeURIComponent(admin.uid);
  const response = await fetcher(url, { headers: { authorization: "Bearer " + token }, redirect: "error", cache: "no-store" });
  if (!response.ok) throw new PublicationRequestError("固定済み選手下書きを取得できません。", response.status === 404 ? 409 : 503);
  const raw = await response.json();
  const fields = raw?.fields;
  const document = fields?.document?.mapValue?.fields;
  const baseRevision = Number(document?.["base-revision"]?.integerValue);
  const payload = document?.payload?.stringValue;
  const matches = raw?.name === documentPath && fields?.["draft-kind"]?.stringValue === "player-drafts"
    && fields?.["target-id"]?.stringValue === id && fields?.["is-publishing"]?.booleanValue === true
    && fields?.["commit-started"]?.booleanValue === true && fields?.["proposal-id"]?.stringValue === draftToken
    && document?.["record-id"]?.stringValue === id && document?.["draft-token"]?.stringValue === draftToken
    && document?.version?.integerValue === "1" && Number.isSafeInteger(baseRevision) && baseRevision >= 1 && baseRevision <= revision
    && validTimestamp(document?.["saved-at"]?.stringValue) && typeof payload === "string" && payload.length <= 700000;
  if (!matches) throw new PublicationRequestError("固定済み選手下書きと公開申請が一致しません。", 409);
  let value;
  try { value = JSON.parse(payload); }
  catch { throw new PublicationRequestError("選手下書きの内容が不正です。"); }
  const validValue = value?.kind === "player" && typeof value["base-player-key"] === "string"
    && Object.keys(value).length === 3 && (allowDelete ? value.player === null
      : validPlayer(value.player) && value.player["management-id"] === id);
  if (!validValue) throw new PublicationRequestError("選手下書きの内容が不正です。");
  return { player: value.player, token: draftToken, "base-player-key": value["base-player-key"] };
}

/** 下書き保存時の原本と現在の確定原本を全項目で比較。JSONキー順に依存しません。 */
export function matchesStaticPlayerBase(existing, baseKey) {
  if (!existing) return baseKey === "";
  if (typeof baseKey !== "string" || !baseKey) return false;
  let previous;
  try { previous = JSON.parse(baseKey); }
  catch { return false; }
  if (!validPlayer(previous)) return false;
  return FIELDS.every(field => field === "created-by-uid"
    ? (existing[field] || "") === (previous[field] || "")
    : existing[field] === previous[field]);
}

/** 公開名・計算属性を原本と照合し、匿名者の実名や認証属性を一般公開へ混ぜません。 */
export function assertStaticPlayerMaster(publicData, calculationPlayers, players) {
  if (!Array.isArray(publicData?.players) || !Array.isArray(calculationPlayers) || !Array.isArray(players)
    || !players.every(validPlayer)) throw new PublicWorkerError("移行用選手原本が不正です。");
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
  if (!valid) throw new PublicWorkerError("選手の公開名・計算属性・確定原本が一致しません。");
}

/** 表示原本だけをv2として暗号化し、認証属性は暗号文の中にも含めません。 */
export async function buildStaticPlayerMaster(publicData, calculationPlayers, players, adminKeys) {
  assertStaticPlayerMaster(publicData, calculationPlayers, players);
  const ordered = players.map(toStaticDisplayPlayer).sort((a, b) => a["management-id"].localeCompare(b["management-id"]));
  return sealAdminAsset(ADMIN_PLAYERS_PATH, { version: 2, players: ordered }, adminKeys);
}

/** 表示情報だけを取得した初回移行用。認証属性の値・欠損はここでは扱いません。 */
export async function buildStaticDisplayPlayerMaster(publicData, calculationPlayers, players, adminKeys) {
  if (!Array.isArray(players) || !players.every(validDisplayPlayer)) throw new PublicWorkerError("移行用選手表示原本が不正です。");
  // 既存の照合処理には表示用の互換値を渡すだけで、保存されるv2原本には認証項目を含めません。
  return buildStaticPlayerMaster(publicData, calculationPlayers, players.map(withDisplayAuthDefaults), adminKeys);
}

/** 管理者の選手閲覧は維持。ログイン属性は本人の担当選手とスーパー管理者に限ります。 */
/** @returns {Promise<import("../../packages/shared/src/types/static-admin-api.ts").StaticAdminPlayersResponse["players"]>} */
export async function readStaticAdminPlayers(assets, catalog, admin, keys) {
  const canRead = !!admin.uid && ["admin", "super-admin"].includes(admin.role);
  if (!canRead) throw new PublicationRequestError("選手原本の閲覧権限がありません。", 403);
  const readAssets = withAdminReadAssetErrorMessage(assets, "確定選手一覧を読み取れません。");
  const players = await loadStaticPlayerOriginals(readAssets, catalog, keys);
  const { text } = await readCatalogAsset(readAssets, catalog, "/data/players.json");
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
  const validVersion = document?.version === 1 || document?.version === 2;
  const validRecord = document?.version === 2 ? validDisplayPlayer : validPlayer;
  if (!validVersion || !Array.isArray(document.players) || !document.players.every(validRecord)
    || new Set(document.players.map(player => player["management-id"])).size !== document.players.length) {
    throw new PublicationRequestError("確定選手原本が不正です。", 503);
  }
  // 旧v1は既存公開版との互換に限定。新規配信は常に認証項目を持たないv2です。
  return document.version === 2 ? document.players.map(withDisplayAuthDefaults) : document.players;
}
