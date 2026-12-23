import { PublicationRequestError } from "../publication/publication-errors.mjs";
import { loadStaticPlayerOriginals, assertStaticPlayerMaster } from "./static-player-master.mjs";
import { readEditableStaticTournamentIds } from "../admin/static-admin-read.mjs";
import { readStaticJson } from "../publication/static-update.mjs";

const ID = /^[a-zA-Z0-9_-]{1,128}$/;

/** 現在の認証紐付けを本人のIDトークンで取得。Firestoreの旧表示名は使用しません。 */
export async function loadLinkedPlayerIds(token, projectId, uid, fetcher = fetch) {
  if (typeof uid !== "string" || !ID.test(uid)) throw new PublicationRequestError("認証UIDが不正です。");
  const root = "projects/" + projectId + "/databases/(default)/documents";
  const filter = (fieldPath, value) => ({ fieldFilter: { field: { fieldPath }, op: "EQUAL", value } });
  // Rulesが全結果について本人かつログイン有効と判定できる条件を指定します。
  const structuredQuery = {
    select: { fields: ["management-id", "firebase-uid", "is-login-enabled"].map(field => ({ fieldPath: "`" + field + "`" })) },
    from: [{ collectionId: "players" }],
    where: { compositeFilter: { op: "AND", filters: [
      filter("`firebase-uid`", { stringValue: uid }),
      filter("`is-login-enabled`", { booleanValue: true }),
    ] } },
  };
  const response = await fetcher("https://firestore.googleapis.com/v1/" + root + ":runQuery", {
    method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ structuredQuery }), cache: "no-store", redirect: "error",
  });
  if (!response.ok) throw new PublicationRequestError("本人の認証紐付けを取得できません。", 503);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new PublicationRequestError("本人の認証紐付けが不正です。", 503);
  const ids = new Set();
  for (const row of rows) {
    if (!row?.document) {
      if (!row || row.error || typeof row.readTime !== "string") throw new PublicationRequestError("認証紐付けの応答が不正です。", 503);
      continue;
    }
    const fields = row.document.fields;
    const id = fields?.["management-id"]?.stringValue;
    const valid = typeof id === "string" && ID.test(id) && row.document.name === root + "/players/" + id
      && fields?.["firebase-uid"]?.stringValue === uid && fields?.["is-login-enabled"]?.booleanValue === true && !ids.has(id);
    if (!valid) throw new PublicationRequestError("本人の認証紐付けが不正です。", 503);
    ids.add(id);
  }
  return ids;
}

/** 管理者に一般アカウントがない・停止中の場合は、本人分だけを空にします。 */
export async function loadAdminLinkedPlayerIds(token, projectId, uid, fetcher = fetch) {
  if (typeof uid !== "string" || !ID.test(uid)) throw new PublicationRequestError("認証UIDが不正です。");
  const root = "projects/" + projectId + "/databases/(default)/documents";
  const name = root + "/accounts/" + uid;
  const response = await fetcher("https://firestore.googleapis.com/v1/" + name, {
    headers: { authorization: "Bearer " + token }, cache: "no-store", redirect: "error",
  });
  // 管理者権限は一般アカウントの存在と独立。通信失敗を未登録扱いにはしません。
  if (response.status === 404) return new Set();
  if (!response.ok) throw new PublicationRequestError("本人のアカウントを確認できません。", 503);
  const document = await response.json();
  const enabled = document?.fields?.enabled?.booleanValue;
  if (document?.name !== name || typeof enabled !== "boolean") {
    throw new PublicationRequestError("本人のアカウントが不正です。", 503);
  }
  return enabled ? loadLinkedPlayerIds(token, projectId, uid, fetcher) : new Set();
}

/** 認証済みactorの閲覧範囲のみを返す。公開JSONや一般用鍵に運営情報・実名を追加しません。 */
export async function readStaticPersonalScope(env, catalog, actor, keys, loadLinkedIds) {
  if (!actor.uid || !["user", "admin", "super-admin"].includes(actor.role)) throw new PublicationRequestError("閲覧権限がありません。", 403);
  const players = await loadStaticPlayerOriginals(env.STATIC_ASSETS, catalog, keys);
  const published = await readStaticJson(env.STATIC_ASSETS, catalog, "/data/players.json");
  const attributes = players.map(player => ({ "management-id": player["management-id"],
    "created-at": player["created-at"], "is-rating-participant": player["is-rating-participant"] }));
  assertStaticPlayerMaster(published, attributes, players);
  const index = await readStaticJson(env.STATIC_ASSETS, catalog, "/data/tournaments/index.json");
  const validIndex = index?.["publish-revision"] === catalog.revision && Array.isArray(index.tournaments)
    && index.tournaments.every(entry => typeof entry?.["tournament-id"] === "string" && ID.test(entry["tournament-id"])
      && Array.isArray(entry["participant-ids"]) && entry["participant-ids"].every(id => typeof id === "string" && ID.test(id)))
    && new Set(index.tournaments.map(entry => entry["tournament-id"])).size === index.tournaments.length;
  if (!validIndex) throw new PublicationRequestError("確定大会一覧が不正です。", 503);
  let tournaments = index.tournaments;
  let visible = players;
  let adminScope;
  if (actor.role === "admin") {
    // 共同管理者を含む管理権限は、公開一覧ではなく暗号化管理用要約から復元します。
    const managed = await readEditableStaticTournamentIds(env, catalog, actor, keys);
    const ids = new Set(managed["tournament-ids"]);
    const managedTournaments = index.tournaments.filter(entry => ids.has(entry["tournament-id"]));
    if (managedTournaments.length !== ids.size) throw new PublicationRequestError("担当大会の一覧が一致しません。", 503);
    const participants = new Set(managedTournaments.flatMap(entry => entry["participant-ids"]));
    const linked = await loadLinkedIds();
    // 見せてよい選手を先に固定。別大会に一緒に出た選手へ閲覧権限を波及させない。
    const own = players.filter(player => linked.has(player["management-id"]));
    visible = own.concat(players.filter(player => !linked.has(player["management-id"]) && participants.has(player["management-id"])));
    const visibleIds = new Set(visible.map(player => player["management-id"]));
    tournaments = index.tournaments.filter(entry => entry["participant-ids"].some(id => visibleIds.has(id)));
    adminScope = {
      "own-player-ids": own.map(player => player["management-id"]),
      "managed-tournament-ids": managedTournaments.map(entry => entry["tournament-id"]),
    };
  } else if (actor.role === "user") {
    // 現在のログイン可否は認証原本だけで判定します。
    // 静的原本の移行時点の認証属性で、新しく有効化された選手を除外しません。
    const ids = await loadLinkedIds();
    visible = players.filter(player => ids.has(player["management-id"]));
  }
  return {
    revision: catalog.revision,
    role: actor.role === "user" ? null : actor.role,
    players: visible.map(player => ({ "management-id": player["management-id"], "player-name": player["player-name"] })),
    "tournament-ids": tournaments.map(entry => entry["tournament-id"]),
    ...adminScope,
  };
}
