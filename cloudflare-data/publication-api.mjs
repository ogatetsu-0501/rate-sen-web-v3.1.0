import { hydrateDomainCandidate } from "./publication-candidate-storage.mjs";
import { validateRatingHistory } from "./rating-history.mjs";
import { buildPreviewPublicCatalog } from "./build-public-files.mjs";
import { snapshotCatalogEntry } from "./snapshot-catalog.mjs";
import { validateSnapshot, toTournamentSnapshot } from "./validate.mjs";
import { readPublicationHead, stagePublication, PublicationConflictError } from "./publication-store.mjs";

const SNAPSHOT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_SNAPSHOTS = 200;

export class PublicationRequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** 全体公開は既存管理画面と同じくスーパー管理者のみに許可します。 */
export function assertGlobalPublisher(admin) {
  if (admin.role !== "super-admin") {
    throw new PublicationRequestError("全体公開の権限がありません。", 403);
  }
}

/** Firebaseの既存共通鍵をサーバー側で読み取り、応答やR2には保存しません。 */
export async function loadPublicationKey(token, projectId, fetcher = fetch) {
  const url = "https://firestore.googleapis.com/v1/projects/"
    + encodeURIComponent(projectId)
    + "/databases/(default)/documents/private-config/private-data";
  const response = await fetcher(url, { headers: { authorization: "Bearer " + token } });
  if (!response.ok) {
    throw new PublicationRequestError("公開用暗号鍵を取得できません。", 503);
  }
  const document = await response.json();
  const keyId = document.fields?.["active-key-id"]?.stringValue;
  const key = document.fields?.keys?.mapValue?.fields?.[keyId]?.stringValue;
  if (!keyId || !key) {
    throw new PublicationRequestError("公開用暗号鍵が未設定です。", 503);
  }
  return { "active-key-id": keyId, keys: { [keyId]: key } };
}

/** 先に保存した不変スナップショットだけを読み込みます。任意のR2キーは受け付けません。 */
async function loadSnapshots(bucket, ids, admin) {
  const snapshots = [];
  for (const id of ids) {
    const object = await bucket.get("preview/snapshots/" + id + ".json");
    if (!object) {
      throw new PublicationRequestError("公開対象の保存済み大会が見つかりません。", 404);
    }
    const record = await object.json();
    if (record["saved-by-uid"] !== admin.uid) {
      throw new PublicationRequestError("自分が保存した公開候補だけを指定してください。", 403);
    }
    // 全体公開の旧APIは全体計算結果付きの入力専用です。大会原本だけのIDは受理しません。
    try {
      validateSnapshot(record.snapshot);
    } catch {
      throw new PublicationRequestError("全体公開用の計算済みスナップショットを保存してください。");
    }
    snapshots.push(record.snapshot);
  }
  return snapshots;
}

/** 
 * 保存済み大会群をひとつの公開候補にまとめます。
 * ブラウザから完成した静的ファイルや暗号鍵を受け取らず、Worker内で生成します。
 */
export async function preparePublication(bucket, admin, payload, loadKey) {
  assertGlobalPublisher(admin);
  const expectedRevision = payload?.["expected-revision"];
  const ids = payload?.["snapshot-ids"];
  const hasValidRevision = Number.isSafeInteger(expectedRevision) && expectedRevision >= 0;
  const hasValidIds = Array.isArray(ids) && !!ids.length && ids.length <= MAX_SNAPSHOTS
    && ids.every(id => typeof id === "string" && SNAPSHOT_ID_PATTERN.test(id))
    && new Set(ids).size === ids.length;
  if (!hasValidRevision || !hasValidIds) {
    throw new PublicationRequestError("基準公開リビジョンまたは保存済み大会IDが不正です。");
  }
  const head = await readPublicationHead(bucket);
  if (head.revision !== expectedRevision) {
    throw new PublicationConflictError();
  }
  const snapshots = await loadSnapshots(bucket, ids, admin);
  // 計算済みレートを再計算せず、履歴と大会の対応関係だけを確認します。
  const history = payload["rating-replay-history"];
  if (history) {
    try {
      validateRatingHistory(history, snapshots);
    } catch {
      throw new PublicationRequestError("レート履歴と確定済み大会が一致しません。");
    }
  }
  const first = snapshots[0];

  // すべて同じ管理者端末の計算結果であることを確認します。
  // 開催日で全体レートを選ばず、異なる計算結果の混在も拒否します。
  const rating = JSON.stringify(first["rating-state"]);
  const statistics = JSON.stringify(first.statistics);
  const hasMixedResults = snapshots.some(snapshot =>
    JSON.stringify(snapshot["rating-state"]) !== rating
    || JSON.stringify(snapshot.statistics) !== statistics);
  if (hasMixedResults) {
    throw new PublicationRequestError("異なる公開計算結果の大会が混在しています。");
  }

  // プレビューでは大会削除をまだ実装しないため、既存大会の欠落を拒否します。
  if (head.candidateKey) {
    const previousObject = await bucket.get(head.candidateKey);
    if (!previousObject) {
      throw new PublicationRequestError("前回の公開候補を取得できません。", 503);
    }
    const previous = await hydrateDomainCandidate(bucket, await previousObject.json());
    const previousIndex = JSON.parse(previous.files["/data/tournaments/index.json"]);
    const nextIds = new Set(snapshots.map(snapshot => snapshot.tournament["tournament-id"]));
    if (previousIndex.tournaments.some(entry => !nextIds.has(entry["tournament-id"]))) {
      throw new PublicationRequestError("前回の公開大会が不足しています。削除は未対応です。");
    }
  }

  const keyDocument = await loadKey();
  const publication = {
    revision: expectedRevision + 1,
    "generated-at": new Date().toISOString(),
    "rating-state": first["rating-state"],
    statistics: first.statistics,
  };
  // 公開選手マスターにはログインID・Firebase UID等を含めません。
  const masters = payload.masters;
  if (!Array.isArray(masters?.players?.players)) {
    throw new PublicationRequestError("公開選手マスターが不足しています。");
  }
  const players = masters.players.players.map(player => ({
    "player-id": player["player-id"],
    "public-name": player["public-name"],
    "is-active": player["is-active"],
  }));
  const hasInvalidPlayer = players.some(player => typeof player["player-id"] !== "string"
    || typeof player["public-name"] !== "string" || typeof player["is-active"] !== "boolean");
  if (hasInvalidPlayer) {
    throw new PublicationRequestError("公開選手マスターが不正です。");
  }
  // 公開ランキング対象は管理端末から明示的に受け取り、非対象選手のレートを配信しません。
  const participantIds = masters["rating-participant-ids"];
  const playerIds = new Set(players.map(player => player["player-id"]));
  const hasValidParticipantIds = Array.isArray(participantIds)
    && participantIds.every(id => typeof id === "string" && playerIds.has(id));
  if (!hasValidParticipantIds) {
    throw new PublicationRequestError("ランキング対象選手の指定が不正です。");
  }
  const visibleIds = new Set(participantIds);
  publication["rating-state"] = {
    ...publication["rating-state"],
    players: Object.fromEntries(Object.entries(publication["rating-state"].players)
      .filter(([id]) => visibleIds.has(id))),
  };
  // R2の保存済み原本は変更せず、公開候補にだけ絞り込みを反映します。
  const publicSnapshots = snapshots.map(snapshot => ({
    ...snapshot,
    tournament: {
      ...snapshot.tournament,
      "public-ratings": (snapshot.tournament["public-ratings"] ?? [])
        .filter(rating => visibleIds.has(rating["player-id"])),
    },
  }));
  const publicMasters = {
    players: { version: 1, "generated-at": publication["generated-at"], players },
    parts: masters.parts,
    notices: masters.notices,
  };
  let files;
  try {
    files = await buildPreviewPublicCatalog(publicSnapshots, keyDocument, publicMasters, publication);
  } catch {
    throw new PublicationRequestError("公開データの生成に失敗しました。入力または暗号鍵を確認してください。");
  }
  // スーパー管理者が確定した選手の計算用属性のみを非公開候補へ保存します。
  // 旧候補は引き続き生成可能ですが、通常管理者の再計算には使用できません。
  const source = masters["calculation-players"];
  let calculationPlayers;
  if (source !== undefined) {
    const valid = Array.isArray(source) && source.length === playerIds.size
      && new Set(source.map(player => player?.["management-id"])).size === playerIds.size
      && source.every(player => playerIds.has(player?.["management-id"])
        && typeof player["created-at"] === "string" && Number.isFinite(Date.parse(player["created-at"])));
    if (!valid) throw new PublicationRequestError("計算用選手マスターが不正です。");
    calculationPlayers = source.map(player => ({
      "management-id": player["management-id"],
      "created-at": player["created-at"],
      "is-rating-participant": visibleIds.has(player["management-id"]),
    }));
  }
  // 旧全体公開の入力も確定時に新形式へ変換します。旧入力は移行元の原本として残します。
  const nextIds = [];
  const catalog = [];
  for (const snapshot of snapshots) {
    const local = toTournamentSnapshot(snapshot);
    const id = crypto.randomUUID();
    await bucket.put("preview/snapshots/" + id + ".json", JSON.stringify({
      "schema-version": 1, "saved-by-uid": admin.uid, "saved-at": publication["generated-at"], snapshot: local,
    }), { httpMetadata: { contentType: "application/json" } });
    nextIds.push(id);
    catalog.push(snapshotCatalogEntry(id, local.tournament, local.matches));
  }
  return stagePublication(bucket, expectedRevision, files, nextIds, {
    "calculation-players": calculationPlayers, "rating-replay-history": history, "snapshot-catalog": catalog, "snapshot-format": 2,
  });
}
