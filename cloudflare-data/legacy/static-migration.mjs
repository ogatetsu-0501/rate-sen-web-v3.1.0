import { isInitialStagedHead } from "./initial-staged-source.mjs";
import { hydrateDomainCandidate } from "./publication-candidate-storage.mjs";
import { activePublicationReservation, activePublicationDomainLocks, readPublicationHead } from "./publication-store.mjs";
import { buildStaticMigrationChanges } from "../migration/static-migration-changes.mjs";
import { ADMIN_PLAYERS_PATH, buildStaticPlayerMaster, toStaticDisplayPlayer } from "../players/static-player-master.mjs";
import { openAdminAsset } from "../admin/static-admin-crypto.mjs";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { buildStaticBattleChanges } from "../battle-analysis/static-battle-analysis.mjs";
import { migrationDigest } from "../migration/static-migration-digest.mjs";
import { decodeAnalysisBatch } from "../battle-analysis/battle-analysis-codec.mjs";

const INDEX = "/data/tournaments/index.json";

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
