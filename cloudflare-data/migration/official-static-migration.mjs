import { buildStaticMigrationChanges } from "./static-migration-changes.mjs";
import { buildStaticDisplayPlayerMaster, ADMIN_PLAYERS_PATH, toStaticDisplayPlayer } from "../players/static-player-master.mjs";
import { buildStaticBattleChanges } from "../battle-analysis/static-battle-analysis.mjs";
import { decodeAnalysisBatch } from "../battle-analysis/battle-analysis-codec.mjs";
import { openAdminAsset, loadAdminKeyDocument } from "../admin/static-admin-crypto.mjs";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { migrationDigest } from "./static-migration-digest.mjs";

/** 正式Firebase版から復元済みの原本を、R2への保存なしで初回配信形式にします。 */
export async function prepareOfficialStaticMigration(verified, players, battle, publicKeys, adminKeys) {
  const { input, files } = verified;
  const keys = loadAdminKeyDocument({ STATIC_ADMIN_KEYS: JSON.stringify(adminKeys) }, publicKeys);
  const byId = new Map();
  const ids = input.snapshots.map((snapshot, i) => {
    // 既存の変換処理が要求する内部参照。R2キーを生成・取得することはありません。
    const id = "00000000-0000-4000-8000-" + String(i + 1).padStart(12, "0");
    byId.set(id, snapshot);
    return id;
  });
  const participantIds = new Set(input.masters["rating-participant-ids"]);
  const calculationPlayers = input.masters["calculation-players"].map(player => ({
    ...player, "is-rating-participant": participantIds.has(player["management-id"]),
  }));
  const candidate = { revision: 1, "snapshot-ids": ids, "calculation-players": calculationPlayers,
    "rating-replay-history": input["rating-replay-history"], files };
  const { changes } = await buildStaticMigrationChanges(candidate, id => byId.get(id), publicKeys, keys);
  changes[ADMIN_PLAYERS_PATH] = await buildStaticDisplayPlayerMaster(input.masters.players, calculationPlayers, players, keys);
  const battleChanges = await buildStaticBattleChanges(battle.batches, publicKeys);
  Object.assign(changes, battleChanges);

  // 管理選手と詳細対戦の復号結果を再照合します。レート再計算はしません。
  const ordered = players.slice().sort((a, b) => a["management-id"].localeCompare(b["management-id"]));
  const restored = await openAdminAsset(ADMIN_PLAYERS_PATH, changes[ADMIN_PLAYERS_PATH], keys);
  if (restored.version !== 2 || await migrationDigest(restored.players) !== await migrationDigest(ordered.map(toStaticDisplayPlayer))) {
    throw new Error("選手表示原本の復号照合に失敗しました。");
  }
  const decoded = [];
  for (const entry of JSON.parse(battleChanges["/data/battle-analysis/index.json"]).batches) {
    decoded.push(await decodeAnalysisBatch(JSON.parse(battleChanges[entry["asset-path"]]), entry["batch-id"], publicKeys));
  }
  if (await migrationDigest(decoded) !== await migrationDigest(battle.batches)) throw new Error("詳細対戦の復号照合に失敗しました。");
  const prepared = await prepareStaticCatalog(undefined, undefined, 1, changes);
  return { prepared, report: { status: "prepared", revision: 1, "source-digest": await migrationDigest({
    input, players: ordered, battle, "public-key-id": publicKeys["active-key-id"], "admin-key-id": keys["active-key-id"],
  }), "catalog-digest": prepared["catalog-digest"], "file-count": Object.keys(prepared.manifest).length,
    "tournament-count": input.snapshots.length, "match-count": input.snapshots.reduce((sum, snapshot) => sum + snapshot.matches.length, 0),
    "player-count": players.length, "battle-count": battle.batches.length, "battle-event-count": battle["event-count"],
    "battle-source-counts": battle.counts, "battle-archive-present": battle["archive-present"], "battle-unindexed-count": battle["unindexed-count"] } };
}
