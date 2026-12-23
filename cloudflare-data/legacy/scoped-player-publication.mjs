import { masterDraftContext, findMasterPublicationReceipt } from "./master-publication-receipt.mjs";
import { createInitialRatingState } from "../../packages/shared/src/initial-rating-state.mjs";
import { validStates } from "../rating/rating-history-validation.mjs";
import { publicPlayerName } from "../../packages/shared/src/public-player-name.mjs";
import { PublicationRequestError } from "./publication-api.mjs";
import { hydrateDomainCandidate } from "./publication-candidate-storage.mjs";
import { withPublicationDomainLock } from "./publication-domain-locks.mjs";
import { readPublicationHead, stagePublication, PublicationConflictError } from "./publication-store.mjs";

const PLAYERS_PATH = "/data/players.json";
const INDEX_PATH = "/data/tournaments/index.json";
const RATING_PATH = "/data/rating-state.json";
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

/** 認証済み管理者のトークンで確定マスターを参照します。秘密のログイン属性は取得しません。 */
export async function loadCommittedPlayer(token, projectId, id, fetcher = fetch) {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new PublicationRequestError("選手IDが不正です。");
  const endpoint = "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(projectId)
    + "/databases/(default)/documents/players/" + encodeURIComponent(id);
  const mask = new URLSearchParams();
  for (const field of ["management-id", "created-by-uid", "player-name", "is-anonymous", "is-active", "is-rating-participant", "created-at", "publication-draft-token"]) {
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
    "publication-draft-token": fields?.["publication-draft-token"]?.stringValue,
  };
}

/** 既存選手の表示情報だけを確定します。 */
export async function stagePlayerDisplayPublication(bucket, admin, input, loadPlayer) {
  return stagePlayerPublication(bucket, admin, input, loadPlayer, false);
}

/** 未参加の新規選手だけを確定し、初期レートを公開状態へ追加します。 */
export async function stagePlayerAddition(bucket, admin, input, loadPlayer) {
  return stagePlayerPublication(bucket, admin, input, loadPlayer, true);
}

/** 選手の追加と表示変更は同じ権限・原本確認を利用します。 */
async function stagePlayerPublication(bucket, admin, input, loadPlayer, isAddition) {
  const expected = input?.["expected-revision"];
  const id = input?.["player-id"];
  const isValid = Number.isSafeInteger(expected) && expected >= 1
    && typeof id === "string" && ID_PATTERN.test(id)
    && Object.keys(input).every(key => ["expected-revision", "player-id", "draft-token", "reservation-token"].includes(key));
  if (!isValid) throw new PublicationRequestError("選手IDまたは基準公開番号が不正です。");

  const draftContext = masterDraftContext(input, id);
  const receipt = await findMasterPublicationReceipt(bucket, admin, input, draftContext);
  if (receipt) return receipt;

  const operation = isAddition ? "player-add" : "player-display-update";
  return withPublicationDomainLock(bucket, operation, admin.uid, expected, async lock => {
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
    const hasValidTarget = isAddition ? !existing.length && !attributes.length
      : existing.length === 1 && attributes.length === 1;
    if (!hasValidTarget) throw new PublicationRequestError("選手の追加・表示更新の対象が一致しません。", 409);
    // 所有者はクライアントの申告ではなくFirestore原本で確認します。
    const player = await loadPlayer(id);
    const canEdit = admin.role === "super-admin" || (!!player?.["created-by-uid"] && player["created-by-uid"] === admin.uid);
    if (!canEdit) throw new PublicationRequestError("この選手の編集権限がありません。", 403);
    // 新管理画面からの申請は、Firestoreで確定した同じトークンに限定します。
    const token = draftContext["draft-token"];
    if (token && player?.["publication-draft-token"] !== token) {
      throw new PublicationRequestError("確定選手と一時保存トークンが一致しません。", 409);
    }
    const hasValidPlayer = player?.["management-id"] === id
      && typeof player["player-name"] === "string" && !!player["player-name"].trim()
      && typeof player["is-anonymous"] === "boolean" && typeof player["is-active"] === "boolean"
      && typeof player["is-rating-participant"] === "boolean"
      && typeof player["created-at"] === "string" && Number.isFinite(Date.parse(player["created-at"]));
    if (!hasValidPlayer) throw new PublicationRequestError("確定選手の形式が不正です。", 503);
    const sameCalculation = !isAddition && player["created-at"] === attributes[0]["created-at"]
      && player["is-rating-participant"] === attributes[0]["is-rating-participant"];
    if (!isAddition && !sameCalculation) throw new PublicationRequestError("選手の計算属性が変更されています。", 409);

    // 公開可能な3項目だけを生成します。ログイン情報・UID・実名は匿名時に出力しません。
    const nextPlayer = { "player-id": id, "public-name": publicPlayerName(player), "is-active": player["is-active"] };
    const players = isAddition ? [...previous.players, nextPlayer]
      : previous.players.map(entry => entry["player-id"] === id ? nextPlayer : entry);
    const nextCalculationPlayers = isAddition ? [...calculationPlayers, {
      "management-id": id, "created-at": player["created-at"], "is-rating-participant": player["is-rating-participant"],
    }] : calculationPlayers;
    const timestamp = new Date().toISOString();
    const files = {
      ...candidate.files,
      [PLAYERS_PATH]: JSON.stringify({ version: 1, "generated-at": timestamp, players }),
      [INDEX_PATH]: JSON.stringify({ ...index, "publish-revision": expected + 1, "generated-at": timestamp }),
    };
    if (isAddition) {
      const rating = JSON.parse(files[RATING_PATH]);
      await assertNewPlayer(bucket, candidate, id, rating);
      // レート計算を実行せず、公開対象者にだけ初期値を追加します。
      if (player["is-rating-participant"]) {
        Object.defineProperty(rating.players, id, { value: createInitialRatingState(), enumerable: true });
        files[RATING_PATH] = JSON.stringify({ ...rating, "updated-at": timestamp });
      }
    }
    return stagePublication(bucket, expected, files, ids, {
      "calculation-players": nextCalculationPlayers,
      "rating-replay-history": candidate["rating-replay-history"],
      "updated-domains": ["players"],
      ...(isAddition ? { "added-player-id": id } : { "players-display-only": true }),
      "publication-lock": lock, "scoped-publisher-uid": admin.uid, ...draftContext,
    });
  }, input["reservation-token"]);
}

/** 過去に使用された選手IDを新規登録として初期化しないよう、確定履歴と原本を確認します。 */
async function assertNewPlayer(bucket, candidate, id, rating) {
  const history = candidate["rating-replay-history"];
  if (!validStates(rating?.players) || history?.version !== 1 || !Array.isArray(history.checkpoints)
    || history.checkpoints.some(checkpoint => !validStates(checkpoint.players))) {
    throw new PublicationRequestError("確定レート履歴が不足しています。", 503);
  }
  if (Object.hasOwn(rating.players, id) || history.checkpoints.some(checkpoint => Object.hasOwn(checkpoint.players, id))) {
    throw new PublicationRequestError("使用済み選手IDを新規登録できません。", 409);
  }
  for (const snapshotId of candidate["snapshot-ids"]) {
    if (typeof snapshotId !== "string" || !/^[a-f0-9-]{36}$/.test(snapshotId)) {
      throw new PublicationRequestError("大会原本参照が不正です。", 503);
    }
    const object = await bucket.get("preview/snapshots/" + snapshotId + ".json");
    if (!object) throw new PublicationRequestError("大会原本が不足しています。", 503);
    const { snapshot } = await object.json();
    const participants = snapshot?.tournament?.["participant-ids"];
    if (!Array.isArray(participants)) throw new PublicationRequestError("大会原本が不正です。", 503);
    if (participants.includes(id)) throw new PublicationRequestError("使用済み選手IDを新規登録できません。", 409);
  }
}
