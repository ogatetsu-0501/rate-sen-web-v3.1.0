import { publicPlayerName } from "../packages/shared/src/public-player-name.mjs";
import { PublicationRequestError } from "./publication-api.mjs";
import { hydrateDomainCandidate } from "./publication-candidate-storage.mjs";
import { withPublicationDomainLock } from "./publication-domain-locks.mjs";
import { readPublicationHead, stagePublication, PublicationConflictError } from "./publication-store.mjs";

const PLAYERS_PATH = "/data/players.json";
const INDEX_PATH = "/data/tournaments/index.json";
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

/** 認証済み管理者のトークンで確定マスターを参照します。秘密のログイン属性は取得しません。 */
export async function loadCommittedPlayer(token, projectId, id, fetcher = fetch) {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new PublicationRequestError("選手IDが不正です。");
  const endpoint = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId)
    + "/databases/(default)/documents/players/" + encodeURIComponent(id);
  const mask = new URLSearchParams();
  for (const field of ["management-id", "created-by-uid", "player-name", "is-anonymous", "is-active", "is-rating-participant", "created-at"]) {
    mask.append("mask.fieldPaths", "`" + field + "`");
  }
  const response = await fetcher(endpoint + "?" + mask, { headers: { authorization: "Bearer " + token } });
  if (!response.ok) throw new PublicationRequestError("確定選手を取得できません。", response.status === 404 ? 404 : 503);
  const { fields } = await response.json();
  return {
    "management-id": fields?.["management-id"]?.stringValue,
    "created-by-uid": fields?.["created-by-uid"]?.stringValue,
    "player-name": fields?.["player-name"]?.stringValue,
    "is-anonymous": fields?.["is-anonymous"]?.booleanValue ?? false,
    "is-active": fields?.["is-active"]?.booleanValue ?? true,
    "is-rating-participant": fields?.["is-rating-participant"]?.booleanValue ?? true,
    "created-at": fields?.["created-at"]?.stringValue,
  };
}

/** 既存選手の表示情報だけを確定します。選手追加・削除・計算属性変更は別経路とします。 */
export async function stagePlayerDisplayPublication(bucket, admin, input, loadPlayer) {
  const expected = input?.["expected-revision"];
  const id = input?.["player-id"];
  const isValid = Number.isSafeInteger(expected) && expected >= 1
    && typeof id === "string" && ID_PATTERN.test(id)
    && Object.keys(input).length === 2;
  if (!isValid) throw new PublicationRequestError("選手IDまたは基準公開番号が不正です。");

  return withPublicationDomainLock(bucket, "player-display-update", admin.uid, expected, async lock => {
    const head = await readPublicationHead(bucket);
    if (head.revision !== expected || head.status !== "published") throw new PublicationConflictError();
    const object = await bucket.get(head.candidateKey);
    if (!object) throw new PublicationRequestError("配信済み候補が不足しています。", 503);
    const candidate = await hydrateDomainCandidate(bucket, await object.json());
    const previous = JSON.parse(candidate.files[PLAYERS_PATH]);
    const index = JSON.parse(candidate.files[INDEX_PATH]);
    const calculationPlayers = candidate["calculation-players"];
    const ids = candidate["snapshot-ids"];
    const hasValidBase = candidate.revision === expected && index["publish-revision"] === expected
      && Array.isArray(previous.players) && Array.isArray(calculationPlayers)
      && Array.isArray(ids) && Array.isArray(index.tournaments)
      && ids.length === index.tournaments.length && new Set(ids).size === ids.length;
    if (!hasValidBase) throw new PublicationRequestError("配信済み候補の形式が不正です。", 503);

    const existing = previous.players.filter(player => player["player-id"] === id);
    const attributes = calculationPlayers.filter(player => player["management-id"] === id);
    if (existing.length !== 1 || attributes.length !== 1) {
      throw new PublicationRequestError("既存選手の表示更新だけが対象です。", 409);
    }
    // 所有者はクライアントの申告ではなくFirestore原本で確認します。
    const player = await loadPlayer(id);
    const canEdit = admin.role === "super-admin" || (!!player?.["created-by-uid"] && player["created-by-uid"] === admin.uid);
    if (!canEdit) throw new PublicationRequestError("この選手の編集権限がありません。", 403);
    const hasValidPlayer = player?.["management-id"] === id
      && typeof player["player-name"] === "string" && !!player["player-name"].trim()
      && typeof player["is-anonymous"] === "boolean" && typeof player["is-active"] === "boolean"
      && typeof player["is-rating-participant"] === "boolean";
    if (!hasValidPlayer) throw new PublicationRequestError("確定選手の形式が不正です。", 503);
    const sameCalculation = player["created-at"] === attributes[0]["created-at"]
      && player["is-rating-participant"] === attributes[0]["is-rating-participant"];
    if (!sameCalculation) throw new PublicationRequestError("選手の計算属性が変更されています。", 409);

    // 公開可能な3項目だけを生成します。ログイン情報・UID・実名は匿名時に出力しません。
    const nextPlayer = { "player-id": id, "public-name": publicPlayerName(player), "is-active": player["is-active"] };
    const players = previous.players.map(entry => entry["player-id"] === id ? nextPlayer : entry);
    const timestamp = new Date().toISOString();
    const files = {
      ...candidate.files,
      [PLAYERS_PATH]: JSON.stringify({ version: 1, "generated-at": timestamp, players }),
      [INDEX_PATH]: JSON.stringify({ ...index, "publish-revision": expected + 1, "generated-at": timestamp }),
    };
    return stagePublication(bucket, expected, files, ids, {
      "calculation-players": calculationPlayers,
      "rating-replay-history": candidate["rating-replay-history"],
      "updated-domains": ["players"], "players-display-only": true,
      "publication-lock": lock, "scoped-publisher-uid": admin.uid,
    });
  });
}
