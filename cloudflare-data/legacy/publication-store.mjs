import { PublicationConflictError } from "../publication/publication-errors.mjs";
export { PublicationConflictError } from "../publication/publication-errors.mjs";
import { buildAssetManifest } from "../../packages/shared/src/asset-manifest.mjs";
import { hydrateDomainCandidate, storePublicationDomains } from "./publication-candidate-storage.mjs";
import { unchangedSnapshotCatalog } from "../tournaments/snapshot-catalog.mjs";

// プレビュー専用のキーに限定し、既存の大会原本には触れません。
const CURRENT_KEY = "preview/publications/current.json";
const CANDIDATE_PREFIX = "preview/publications/candidates/";

// 公開配信番号と、計算・編集対象の版を分離します。
export const PUBLICATION_DOMAINS = Object.freeze(["tournament-rating", "players", "parts", "notices"]);

/** 旧候補は全系統を既存公開番号から開始し、移行時に原本を変更しません。 */
export function readDomainRevisions(head) {
  const revisions = head.record?.["domain-revisions"];
  return Object.fromEntries(PUBLICATION_DOMAINS.map(domain => {
    const revision = revisions?.[domain] ?? head.revision;
    if (!Number.isSafeInteger(revision) || revision < 0 || revision > head.revision) {
      throw new Error("系統別公開リビジョンが不正です。");
    }
    return [domain, revision];
  }));
}

/** 純粋追加では変わらない、統計計算用パーツマスターの版です。旧候補は通常の版を使用します。 */
export function readPartsCalculationRevision(head) {
  const partsRevision = readDomainRevisions(head).parts;
  const revision = head.record?.["parts-calculation-revision"] ?? partsRevision;
  const isValid = Number.isSafeInteger(revision) && revision >= 0 && revision <= partsRevision;
  if (!isValid) throw new Error("パーツ計算リビジョンが不正です。");
  return revision;
}

/** 表示情報の更新では変わらない選手計算用の版です。 */
export function readPlayersCalculationRevision(head) {
  const playersRevision = readDomainRevisions(head).players;
  const revision = head.record?.["players-calculation-revision"] ?? playersRevision;
  const isValid = Number.isSafeInteger(revision) && revision >= 0 && revision <= playersRevision;
  if (!isValid) throw new Error("選手計算リビジョンが不正です。");
  return revision;
}

/** 更新対象だけ版を進めます。未指定の旧全体更新は全系統を進めます。 */
export function nextDomainRevisions(head, domains = PUBLICATION_DOMAINS) {
  if (!Array.isArray(domains) || !domains.length || domains.some(domain => !PUBLICATION_DOMAINS.includes(domain))) {
    throw new Error("公開更新の対象系統が不正です。");
  }
  const revisions = readDomainRevisions(head);
  for (const domain of new Set(domains)) revisions[domain] += 1;
  return revisions;
}

/** 先行公開がある場合は再試行を促し、公開基準の不一致とは区別します。 */
export class PublicationBusyError extends PublicationConflictError {
  constructor() {
    super();
    this.name = "PublicationBusyError";
    this.message = "別の公開処理が進行中です。時間をおいてから再度実行してください。";
  }
}

// 予約・Worker確定ロックは同じ最長保持時間を使用します。
export const PUBLICATION_RESERVATION_MS = 15 * 60 * 1000;

/** 期限を明示した確定ロックだけを失効扱いにします。移行前のロックは勝手に奪いません。 */
export function activePublicationDomainLocks(head, now = Date.now()) {
  const locks = head.record?.["domain-locks"] ?? {};
  return Object.fromEntries(Object.entries(locks).filter(([, lock]) =>
    !Number.isFinite(lock["expires-at"]) || lock["expires-at"] > now));
}

/** 有効期限を過ぎた予約は新規取得できます。古い予約トークンでの確定は拒否します。 */
export function activePublicationReservation(head, now = Date.now()) {
  const reservation = head.record?.["publication-reservation"];
  return reservation && reservation["expires-at"] > now ? reservation : undefined;
}

export function assertPublicationReservation(head, owner, token, now = Date.now()) {
  const reservation = activePublicationReservation(head, now);
  if (token !== undefined) {
    if (!reservation || reservation.owner !== owner || reservation.token !== token) {
      throw new PublicationBusyError();
    }
  } else if (reservation) {
    throw new PublicationBusyError();
  }
}

/** 現在の公開候補と条件付き更新に必要なETagを取得します。 */
export async function readPublicationHead(bucket) {
  const object = await bucket.get(CURRENT_KEY);
  if (!object) {
    return { revision: 0, etag: null };
  }
  const head = await object.json();
  if (!Number.isSafeInteger(head.revision) || head.revision < 1 || !object.etag) {
    throw new Error("公開リビジョンの保存状態が不正です。");
  }
  return { revision: head.revision, etag: object.etag, candidateKey: head["candidate-key"], status: head.status, record: head };
}

/** 確定対象のロックを照合し、成功時にだけ自分のロックを解除する計画を返します。 */
function locksAfterStage(head, context) {
  const locks = activePublicationDomainLocks(head);
  const domains = context["updated-domains"] ?? PUBLICATION_DOMAINS;
  const lock = context["publication-lock"];
  if (!lock) {
    if (Object.keys(locks).length) throw new PublicationBusyError();
    return locks;
  }

  const revisions = readDomainRevisions(head);
  const isPublished = head.status === "published" && head.record?.["published-revision"] === head.revision;
  const validDomains = Array.isArray(lock.domains) && lock.domains.length === domains.length
    && domains.every(domain => lock.domains.includes(domain));
  const ownsLocks = validDomains && domains.every(domain => {
    const current = locks[domain];
    return !!current && current.owner === lock.owner && current.token === lock.token
      && current.revision === revisions[domain];
  });
  if (!isPublished || !ownsLocks) throw new PublicationConflictError();
  return Object.fromEntries(Object.entries(locks).filter(([domain]) => !domains.includes(domain)));
}

/**
 * 完成済みの公開ファイル一式を不変オブジェクトとして保存します。
 * この段階ではStatic Assetsをデプロイしません。
 * 条件付きPUTに失敗した候補は参照されないため、既存の確定状態を壊しません。
 */
export async function stagePublication(bucket, expectedRevision, files, snapshotIds = [], context = {}) {
  const hasValidRevision = Number.isSafeInteger(expectedRevision) && expectedRevision >= 0;
  if (!hasValidRevision) {
    throw new Error("基準公開リビジョンが不正です。");
  }
  const head = await readPublicationHead(bucket);
  if (head.revision !== expectedRevision || head.status === "publishing" || head.status === "activation-uncertain") {
    throw new PublicationConflictError();
  }

  // 予約取得後の旧クライアントや、期限切れ・解除済みの計算結果を確定させません。
  const lock = context["publication-lock"];
  assertPublicationReservation(head, lock?.owner, lock?.reservationToken);
  const nextLocks = locksAfterStage(head, context);

  // 一覧と全大会ファイルが揃っている場合だけ候補を確定します。
  const indexText = files?.["/data/tournaments/index.json"];
  const requiredPaths = [
    "/data/players.json", "/data/parts.json", "/data/notices.json",
    "/data/rating-state.json", "/data/statistics.json",
  ];
  const hasRequiredFiles = requiredPaths.every(path => typeof files?.[path] === "string");
  if (!indexText || !hasRequiredFiles) {
    throw new Error("公開ファイル一式が不足しています。");
  }
  const revision = expectedRevision + 1;
  const domains = context["updated-domains"] ?? PUBLICATION_DOMAINS;
  const domainRevisions = nextDomainRevisions(head, domains);
  // 既存項目と使用済みIDを検査した追加専用APIだけが計算版を維持できます。
  const isAdditionOnly = context["parts-additions-only"] === true
    && domains.length === 1 && domains.includes("parts") && !!context["publication-lock"];
  const changesPartsCalculation = domains.includes("parts") && !isAdditionOnly;
  const partsCalculationRevision = changesPartsCalculation
    ? domainRevisions.parts : readPartsCalculationRevision(head);
  const isPlayerDisplayOnly = !!context["players-display-only"]
    && domains.length === 1 && domains.includes("players") && !!context["publication-lock"];
  const addedPlayerId = context["added-player-id"];
  const isPlayerAddition = typeof addedPlayerId === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(addedPlayerId)
    && domains.length === 1 && domains.includes("players") && !!context["publication-lock"];
  if (addedPlayerId !== undefined && !isPlayerAddition) throw new Error("選手追加の確定条件が不正です。");
  const changesPlayersCalculation = domains.includes("players") && !isPlayerDisplayOnly && !isPlayerAddition;
  const playersCalculationRevision = changesPlayersCalculation
    ? domainRevisions.players : readPlayersCalculationRevision(head);
  const index = JSON.parse(indexText);
  const hasMatchingRevision = index["publish-revision"] === revision;
  const hasTournaments = Array.isArray(index.tournaments) && !!index.tournaments.length;
  if (!hasMatchingRevision || !hasTournaments) {
    throw new Error("公開一覧のリビジョンまたは大会一覧が不正です。");
  }
  const seen = new Set();
  for (const entry of index.tournaments) {
    const path = entry["asset-path"];
    const isSafePath = typeof path === "string" && /^\/data\/tournaments\/\d{4}-\d{2}\/[a-zA-Z0-9_-]{1,128}\.json$/.test(path);
    if (!isSafePath || seen.has(path) || typeof files[path] !== "string") {
      throw new Error("大会の公開ファイルが不足または重複しています。");
    }
    const asset = JSON.parse(files[path]);
    if (asset["tournament-id"] !== entry["tournament-id"] || asset["held-on"] !== entry["held-on"]) {
      throw new Error("公開一覧と大会ファイルが一致しません。");
    }
    seen.add(path);
  }

  // 前の確定候補から、同一内容のハッシュだけを再利用します。
  // クライアントの未検証ハッシュを採用すると別ファイルが配信される恐れがあるため、
  // 新規・変更分はここで1度だけ算出し、確定済み候補の一部として保存します。
  let previous;
  if (head.candidateKey) {
    const object = await bucket.get(head.candidateKey);
    if (!object) throw new Error("基準公開候補が見つかりません。");
    previous = await hydrateDomainCandidate(bucket, await object.json());
    if (previous.revision !== head.revision) throw new PublicationConflictError();
  }
  // 追加番号は信頼済み候補から引き継ぎ、全体の計算属性変更時は古い追加情報を破棄します。
  const playerAddedRevisions = changesPlayersCalculation ? {} : { ...previous?.["player-added-revisions"] };
  if (isPlayerAddition) {
    if (Object.hasOwn(playerAddedRevisions, addedPlayerId)) throw new PublicationConflictError();
    Object.defineProperty(playerAddedRevisions, addedPlayerId, { value: revision, enumerable: true });
  }
  const { manifest } = await buildAssetManifest(files, previous
    ? { files: previous.files, manifest: previous["asset-manifest"] } : undefined);
  const storedDomains = await storePublicationDomains(bucket, files, previous);

  // 原本一覧は確定時に生成し、原本参照が変わらないマスター更新では再利用します。
  const unchangedCatalog = unchangedSnapshotCatalog(previous, snapshotIds);
  const snapshotCatalog = context["snapshot-catalog"] ?? unchangedCatalog;
  // 移行済みの全原本だけがv2と明示できるよう、未変更の参照または検証済み生成元から引き継ぎます。
  const snapshotFormat = context["snapshot-format"] === 2 || (previous?.["snapshot-format"] === 2 && !!unchangedCatalog) ? 2 : undefined;
  const canKeepStatistics = !domains.includes("tournament-rating") && !changesPartsCalculation
    && previous?.files["/data/statistics.json"] === files["/data/statistics.json"];
  const statisticsReuseVersion = context["statistics-reuse-version"] === 1
    || (canKeepStatistics && previous?.["statistics-reuse-version"] === 1) ? 1 : undefined;
  // 候補の保存が完了してから、唯一の参照先をETagで切り替えます。
  const key = CANDIDATE_PREFIX + crypto.randomUUID() + ".json";
  await bucket.put(key, JSON.stringify({ revision, "domain-revisions": domainRevisions, "parts-calculation-revision": partsCalculationRevision, "players-calculation-revision": playersCalculationRevision, "player-added-revisions": playerAddedRevisions, ...storedDomains, "asset-manifest": manifest, "snapshot-ids": snapshotIds, "snapshot-format": snapshotFormat, "snapshot-catalog": snapshotCatalog, "statistics-reuse-version": statisticsReuseVersion, "calculation-players": context["calculation-players"], "rating-replay-history": context["rating-replay-history"] }), {
    httpMetadata: { contentType: "application/json" },
  });
  // 候補生成中に予約・確定ロックが失効した場合も参照先を変更しません。
  assertPublicationReservation(head, lock?.owner, lock?.reservationToken);
  locksAfterStage(head, context);
  const onlyIf = head.etag ? { etagMatches: head.etag } : { etagDoesNotMatch: "*" };
  const updated = await bucket.put(CURRENT_KEY, JSON.stringify({
    revision,
    "candidate-key": key,
    "domain-revisions": domainRevisions,
    "parts-calculation-revision": partsCalculationRevision,
    "players-calculation-revision": playersCalculationRevision,
    "domain-locks": nextLocks,
    status: "staged",
    "scoped-publisher-uid": context["scoped-publisher-uid"],
    "proposal-id": context["proposal-id"],
    "draft-token": context["draft-token"],
    "draft-target-id": context["draft-target-id"],
    "published-draft-receipts": head.record?.["published-draft-receipts"] ?? {},
    "published-revision": head.record?.["published-revision"] ?? 0,
    "published-candidate-key": head.record?.["published-candidate-key"] ?? (head.status === "published" ? head.candidateKey : null),
  }), {
    onlyIf,
    httpMetadata: { contentType: "application/json" },
  });
  if (!updated) {
    throw new PublicationConflictError();
  }
  return { revision, "candidate-key": key, status: "staged" };
}

/** 同じ管理レコードのETagで状態を更新し、候補作成と配信を排他制御します。 */
export async function updatePublicationState(bucket, head, changes) {
  if (!head.etag || !head.record) throw new PublicationConflictError();
  const record = { ...head.record, ...changes, "updated-at": new Date().toISOString() };
  const result = await bucket.put(CURRENT_KEY, JSON.stringify(record), {
    onlyIf: { etagMatches: head.etag },
    httpMetadata: { contentType: "application/json" },
  });
  if (!result) throw new PublicationConflictError();
  return readPublicationHead(bucket);
}
