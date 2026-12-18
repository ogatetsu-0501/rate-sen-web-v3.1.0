import { validateRatingHistory } from "../rating/rating-history-validation.mjs";
import { toTournamentSnapshot } from "../tournaments/validate.mjs";
import { readSnapshotCatalog, matchesSnapshotCatalog, snapshotCatalogEntry } from "../tournaments/snapshot-catalog.mjs";
import { acceptPreparedTournamentAsset } from "../storage/build-public-files.mjs";
import { buildStaticTournamentAsset } from "../../packages/shared/src/tournament-asset.mjs";
import { sealAdminAsset } from "../admin/static-admin-crypto.mjs";
import { collectUsedPartIds } from "../masters/static-master-publication.mjs";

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

/** 照合済みの移行元候補を変換します。公開レート・統計を再計算せず、大会の暗号化領域だけを分離します。 */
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
