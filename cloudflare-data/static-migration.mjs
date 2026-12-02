import { isInitialStagedHead } from "./initial-staged-source.mjs";
import { hydrateDomainCandidate } from "./publication-candidate-storage.mjs";
import { activePublicationReservation, activePublicationDomainLocks, readPublicationHead } from "./publication-store.mjs";
import { validateRatingHistory } from "./rating-history.mjs";
import { toTournamentSnapshot } from "./validate.mjs";
import { readSnapshotCatalog, matchesSnapshotCatalog, snapshotCatalogEntry } from "./snapshot-catalog.mjs";
import { acceptPreparedTournamentAsset } from "./build-public-files.mjs";
import { buildStaticTournamentAsset } from "../packages/shared/src/tournament-asset.mjs";
import { sealAdminAsset } from "./static-admin-crypto.mjs";
import { prepareStaticCatalog } from "./static-data-catalog.mjs";
import { ADMIN_PLAYERS_PATH, buildStaticPlayerMaster, toStaticDisplayPlayer } from "./static-player-master.mjs";
import { collectUsedPartIds } from "./static-master-publication.mjs";
import { buildStaticBattleChanges } from "./static-battle-analysis.mjs";
import { migrationDigest } from "./static-migration-digest.mjs";
import { decodeAnalysisBatch } from "./battle-analysis-storage.mjs";
import { openAdminAsset } from "./static-admin-crypto.mjs";

const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const INDEX = "/data/tournaments/index.json";
const MASTER_PATHS = ["/data/players.json", "/data/parts.json", "/data/notices.json", "/data/rating-state.json", "/data/statistics.json"];
const ADMIN_ROOT = "/data/admin/";

function assertValidPlayers(players, calculationPlayers) {
  const list = players?.players;
  if (!Array.isArray(list) || !Array.isArray(calculationPlayers)) throw new Error("確定選手マスターが不足しています。");
  const ids = new Set(list.map(player => player?.["player-id"]));
  const attributes = new Set(calculationPlayers.map(player => player?.["management-id"]));
  const valid = ids.size === list.length && attributes.size === calculationPlayers.length
    && ids.size === attributes.size
    && list.every(player => typeof player["player-id"] === "string" && ID.test(player["player-id"])
      && typeof player["public-name"] === "string" && typeof player["is-active"] === "boolean"
      && Object.keys(player).every(field => ["player-id", "public-name", "is-active"].includes(field)))
    && calculationPlayers.every(player => ids.has(player["management-id"])
      && typeof player["is-rating-participant"] === "boolean"
      && typeof player["created-at"] === "string" && Number.isFinite(Date.parse(player["created-at"])));
  if (!valid) throw new Error("公開選手と計算用選手の対応が不正です。");
  return new Set(calculationPlayers.filter(player => player["is-rating-participant"]).map(player => player["management-id"]));
}

/** 移行元は確定済みR2候補だけです。公開レート・統計を再計算せず、大会の暗号化領域だけを分離します。 */
export async function buildStaticMigrationChanges(candidate, loadSnapshot, publicKeys, adminKeys) {
  const files = candidate?.files;
  if (!files || !MASTER_PATHS.every(path => typeof files[path] === "string")
    || typeof files[INDEX] !== "string") throw new Error("公開済みJSONが不足しています。");
  const index = JSON.parse(files[INDEX]);
  const ids = candidate["snapshot-ids"];
  const valid = Number.isSafeInteger(candidate.revision) && candidate.revision >= 1
    && index["publish-revision"] === candidate.revision && Array.isArray(index.tournaments)
    && Array.isArray(ids) && !!ids.length && ids.length === index.tournaments.length
    && new Set(ids).size === ids.length && ids.every(id => typeof id === "string" && UUID.test(id));
  if (!valid) throw new Error("大会一覧と原本参照が一致しません。");
  const entries = new Map(index.tournaments.map(entry => [entry["tournament-id"], entry]));
  if (entries.size !== ids.length) throw new Error("大会一覧に重複があります。");
  const summaries = readSnapshotCatalog(candidate, index);
  const calculationPlayers = candidate["calculation-players"];
  const visibleIds = assertValidPlayers(JSON.parse(files[MASTER_PATHS[0]]), calculationPlayers);
  const changes = Object.fromEntries(MASTER_PATHS.map(path => [path, files[path]]));
  changes[INDEX] = files[INDEX];
  const snapshots = [];
  const catalog = [];
  const seen = new Set();

  // 公開済みの各大会と原本の対応を検証し、一般用・管理用の二つのJSONへ変換します。
  for (const [position, snapshotId] of ids.entries()) {
    const snapshot = toTournamentSnapshot(await loadSnapshot(snapshotId));
    const tournament = snapshot.tournament;
    const id = tournament["tournament-id"];
    const entry = entries.get(id);
    const expectedPath = "/data/tournaments/" + tournament["held-on"].slice(0, 7) + "/" + id + ".json";
    const matches = ID.test(id) && !!entry && !seen.has(id) && entry["asset-path"] === expectedPath
      && typeof files[expectedPath] === "string"
      && (!summaries || matchesSnapshotCatalog(summaries[position], snapshotId, tournament));
    if (!matches) throw new Error("大会原本と公開一覧が一致しません。");
    seen.add(id);
    const publicSnapshot = { ...snapshot, tournament: { ...tournament,
      "public-ratings": (tournament["public-ratings"] ?? []).filter(rating => visibleIds.has(rating["player-id"])),
    } };
    // 旧鍵も含む鍵文書で、公開内容と元の暗号文が原本と一致することを確認します。
    const previous = JSON.parse(files[expectedPath]);
    const oldKeyId = previous["private-data"]?.["key-id"];
    if (!oldKeyId || !Object.hasOwn(publicKeys.keys, oldKeyId)) throw new Error("旧大会の復号鍵が不足しています。");
    await acceptPreparedTournamentAsset(publicSnapshot, { "active-key-id": oldKeyId, keys: publicKeys.keys }, files[expectedPath]);
    const asset = await buildStaticTournamentAsset(publicSnapshot, publicKeys);
    if (asset.path !== expectedPath) throw new Error("移行後の公開パスが一致しません。");
    changes[asset.path] = JSON.stringify(asset.data);

    // 管理専用の完全原本はWorkerの鍵で暗号化し、一般鍵に含めません。
    const path = ADMIN_ROOT + "tournaments/" + id + ".json";
    changes[path] = await sealAdminAsset(path, snapshot, adminKeys);
    snapshots.push(snapshot);
    const summary = summaries?.[position];
    catalog.push({ path, tournament: snapshotCatalogEntry(snapshotId, tournament).tournament,
      "used-part-ids": collectUsedPartIds(tournament),
      "statistics-input": summary?.["statistics-input"] ?? snapshotCatalogEntry(snapshotId, tournament, snapshot.matches)["statistics-input"] });
  }
  const expectedFiles = new Set([...MASTER_PATHS, INDEX, ...index.tournaments.map(entry => entry["asset-path"])]);
  if (Object.keys(files).length !== expectedFiles.size || Object.keys(files).some(path => !expectedFiles.has(path))) {
    throw new Error("移行対象外の公開ファイルがあります。");
  }
  const history = candidate["rating-replay-history"];
  validateRatingHistory(history, snapshots);
  const historyPath = ADMIN_ROOT + "rating-history.json";
  changes[historyPath] = await sealAdminAsset(historyPath, history, adminKeys);
  const statePath = ADMIN_ROOT + "publication-state.json";
  changes[statePath] = await sealAdminAsset(statePath, {
    version: 1, "source-revision": candidate.revision, "calculation-players": calculationPlayers,
    "snapshot-catalog": catalog, "statistics-reuse-version": candidate["statistics-reuse-version"] ?? null,
  }, adminKeys);
  return { changes, "tournament-count": snapshots.length };
}

/** 一括移行の準備だけを実行します。R2書き込み・デプロイ・DO初期化は行いません。 */
export async function prepareR2StaticMigration(bucket, expectedRevision, publicKeys, adminKeys, loadPlayers, loadBattles, { targetRevision = expectedRevision, allowInitialStaged = false } = {}) {
  if (targetRevision !== expectedRevision && targetRevision !== expectedRevision + 1) throw new Error("移行先公開番号が不正です。");
  const head = await readPublicationHead(bucket);
  const isPublished = head.status === "published" && head.revision === expectedRevision
    && head.record["published-revision"] === expectedRevision && !!head.candidateKey
    && (head.record["published-candidate-key"] ?? head.candidateKey) === head.candidateKey
    && !activePublicationReservation(head) && !Object.keys(activePublicationDomainLocks(head)).length;
  const isInitialStaged = allowInitialStaged && expectedRevision === 1 && targetRevision === 2 && isInitialStagedHead(head);
  if (!isPublished && !isInitialStaged) throw new Error("移行元が確定済みの単一公開版ではありません。");
  const object = await bucket.get(head.candidateKey);
  if (!object) throw new Error("移行元の確定候補が不足しています。");
  const candidate = await hydrateDomainCandidate(bucket, await object.json());
  if (candidate.revision !== expectedRevision) throw new Error("移行元の公開番号が一致しません。");
  const originals = [];
  const result = await buildStaticMigrationChanges(candidate, async id => {
    const object = await bucket.get("preview/snapshots/" + id + ".json");
    if (!object) throw new Error("大会原本が不足しています。");
    const snapshot = (await object.json()).snapshot;
    originals.push({ id, digest: await migrationDigest(snapshot) });
    return snapshot;
  }, publicKeys, adminKeys);
  // 全選手を確定候補と突き合わせるため、未公開追加・表示変更も見逃さず停止します。
  const players = await loadPlayers();
  result.changes[ADMIN_PLAYERS_PATH] = await buildStaticPlayerMaster(JSON.parse(candidate.files["/data/players.json"]),
    candidate["calculation-players"], players, adminKeys);
  // 詳細対戦の全保存先を統合し、移行時にも投稿単位の新形式で復号照合します。
  const battle = await loadBattles();
  const battleChanges = await buildStaticBattleChanges(battle.batches, publicKeys);
  Object.assign(result.changes, battleChanges);
  // 暗号化し直した全投稿と管理選手を復号して移行元と比較します。
  const master = await openAdminAsset(ADMIN_PLAYERS_PATH, result.changes[ADMIN_PLAYERS_PATH], adminKeys);
  const orderedPlayers = players.slice().sort((a, b) => a["management-id"].localeCompare(b["management-id"]));
  // 移行元の変更検出は引き続き認証属性を含む全項目。配信内容は表示原本だけを比較します。
  const playerDigest = await migrationDigest(orderedPlayers);
  const displayDigest = await migrationDigest(orderedPlayers.map(toStaticDisplayPlayer));
  if (master.version !== 2 || await migrationDigest(master.players) !== displayDigest) {
    throw new Error("移行後の選手表示原本が一致しません。");
  }
  const battleIndex = JSON.parse(battleChanges["/data/battle-analysis/index.json"]);
  const decoded = [];
  for (const entry of battleIndex.batches) {
    const batch = await decodeAnalysisBatch(JSON.parse(battleChanges[entry["asset-path"]]), entry["batch-id"], publicKeys);
    decoded.push(batch);
  }
  const battleDigest = await migrationDigest(battle);
  if (await migrationDigest(decoded) !== await migrationDigest(battle.batches)) throw new Error("移行後の詳細対戦が一致しません。");
  const sourceDigest = await migrationDigest({
    revision: expectedRevision, "source-status": head.status, "candidate-key": head.candidateKey,
    candidate: await migrationDigest(candidate), originals, players: playerDigest, battle: battleDigest,
    "public-key-id": publicKeys["active-key-id"], "admin-key-id": adminKeys["active-key-id"],
  });
  if (targetRevision !== expectedRevision) {
    const index = JSON.parse(result.changes[INDEX]);
    result.changes[INDEX] = JSON.stringify({ ...index, "publish-revision": targetRevision });
  }
  const prepared = await prepareStaticCatalog(undefined, undefined, targetRevision, result.changes);
  // 読取中に公開・予約が変わった場合は最初からやり直します。
  async function assertHeadUnchanged() {
    const latest = await readPublicationHead(bucket);
    if (latest.etag !== head.etag || latest.candidateKey !== head.candidateKey) {
      throw new Error("移行元の公開状態が変更されました。");
    }
  }
  await assertHeadUnchanged();
  // 配信直前に外部の可変データを再取得します。旧経路の停止は運用上も必須です。
  async function verifySource() {
    await assertHeadUnchanged();
    const latestPlayers = await loadPlayers();
    const latestBattle = await loadBattles();
    const samePlayers = await migrationDigest(latestPlayers.slice().sort((a, b) => a["management-id"].localeCompare(b["management-id"]))) === playerDigest;
    const sameBattle = await migrationDigest(latestBattle) === battleDigest;
    if (!samePlayers || !sameBattle) throw new Error("移行元の選手または詳細対戦が変更されました。");
    await assertHeadUnchanged();
  }
  return { ...result, "source-digest": sourceDigest, verifySource, "player-count": players.length, "battle-count": battle.batches.length,
    "battle-event-count": battle["event-count"], "battle-source-counts": battle.counts,
    "battle-archive-present": battle["archive-present"], "battle-unindexed-count": battle["unindexed-count"], prepared };
}
