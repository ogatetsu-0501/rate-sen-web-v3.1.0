import { readFile, realpath, mkdir, writeFile } from "node:fs/promises";
import { dirname, basename, resolve, relative, isAbsolute, join, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { verifyInitialMigration } from "./initial-migration-cli.mjs";
import { assertMigrationSourceCurrent, readOfficialPublicJson, INDEX_PATH, MASTER_PATHS } from "./initial-migration-source.mjs";
import { withMigrationFirebase } from "./player-auth-migration-cli.mjs";
import { decodePlayer } from "./static-player-master.mjs";
import { loadBattleMigrationSources } from "./static-battle-migration.mjs";
import { createOfficialBattleArchive } from "./official-battle-archive.mjs";
import { prepareOfficialStaticMigration } from "./official-static-migration.mjs";
import { migrationDigest } from "./static-migration-digest.mjs";
import { preserveStaticCatalog, readCatalogAsset } from "./static-data-catalog.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "download <new-public-dir> | prepare <public-dir> <history-json> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir> <new-output-dir>";

async function readJson(path) {
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
}

async function createOutput(directory) {
  const target = join(await realpath(dirname(resolve(directory))), basename(directory));
  const rel = relative(await realpath(ROOT), target);
  if (!rel || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep))) throw new Error("保存先はGit作業ツリー外に指定してください。");
  await mkdir(target, { mode: 0o700 });
  return target;
}

async function writeNew(root, path, content) {
  const file = join(root, path);
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file, content, { flag: "wx", mode: 0o600 });
}

/** 最新公開済みJSONを取り直し、全ファイルの再取得照合後にだけレポートを保存します。 */
export async function downloadOfficialPublic(directory, fetcher = fetch) {
  const index = await readOfficialPublicJson(INDEX_PATH, fetcher);
  const valid = index?.version === 1 && Array.isArray(index.tournaments) && !!index.tournaments.length
    && index.tournaments.every(entry => typeof entry.month === "string" && /^\d{4}-\d{2}$/.test(entry.month));
  if (!valid) throw new Error("正式版の大会一覧が不正です。");
  const months = new Set(index.tournaments.map(entry => entry.month));
  const paths = MASTER_PATHS.concat([...months].map(month => "tournaments/" + month + ".json"));
  const output = await createOutput(directory);
  await writeNew(output, INDEX_PATH, JSON.stringify(index));
  for (const path of paths) await writeNew(output, path, JSON.stringify(await readOfficialPublicJson(path, fetcher)));
  const checked = await assertMigrationSourceCurrent(output, fetcher);
  const report = { status: "verified", "tournament-count": index.tournaments.length, ...checked };
  await writeNew(output, "source-report.json", JSON.stringify(report, null, 2));
  return report;
}

// REST移行時と同じ選手デコーダをSDK原本にも使用し、型や既定値の差を作りません。
const PLAYER_FIELDS = ["management-id", "created-by-uid", "player-name", "is-anonymous", "is-active", "is-rating-participant",
  "created-at", "updated-at", "login-id", "user-id", "firebase-uid", "is-login-enabled"];
function decodeSdkPlayer(doc) {
  const data = doc.data();
  const fields = {};
  for (const field of PLAYER_FIELDS) {
    if (!Object.hasOwn(data, field)) continue;
    const value = data[field];
    if (typeof value === "string") fields[field] = { stringValue: value };
    else if (typeof value === "boolean") fields[field] = { booleanValue: value };
    else throw new Error("選手原本の型が不正です。");
  }
  return decodePlayer({ name: "players/" + doc.id, fields });
}

async function loadOfficialFirestore(db) {
  return db.runTransaction(async tx => {
    const [players, battles, keys, mode, registry] = await Promise.all([
      tx.get(db.collection("players")), tx.get(db.collection("battle-analysis-batches")),
      tx.get(db.doc("private-config/private-data")), tx.get(db.doc("system-config/player-auth-mode")),
      tx.get(db.doc("system-config/player-auth-registry")),
    ]);
    if (mode.exists || registry.exists || !keys.exists) throw new Error("正式Firestoreの移行前状態が不正です。");
    return { players: players.docs.map(decodeSdkPlayer).sort((a, b) => a["management-id"].localeCompare(b["management-id"])),
      batches: battles.docs.map(doc => {
        const data = doc.data();
        if (Object.hasOwn(data, "batch-id") && data["batch-id"] !== doc.id) throw new Error("詳細対戦のIDが一致しません。");
        return { ...data, "batch-id": doc.id };
      }).sort((a, b) => a["batch-id"].localeCompare(b["batch-id"])), keys: keys.data() };
  }, { readOnly: true });
}

/** 最新の公開データ・Firestore・詳細対戦アーカイブを前後で照合して配信素材だけ作成します。 */
export async function buildOfficialAssets(options, operations) {
  await operations.checkPublic(options.publicDir);
  const history = await readJson(options.historyPath);
  const adminKeys = await readJson(options.adminKeysPath);
  const first = await operations.loadFirestore();
  const verified = await verifyInitialMigration(options.publicDir, history, first.keys, first.players);
  const battle = await operations.loadBattle(first.keys, async () => first.batches);
  const result = await prepareOfficialStaticMigration(verified, first.players, battle, first.keys, adminKeys);
  const latest = await operations.loadFirestore();
  const latestBattle = await operations.loadBattle(latest.keys, async () => latest.batches);
  if (await migrationDigest(first) !== await migrationDigest(latest) || !isDeepStrictEqual(battle, latestBattle)) {
    throw new Error("準備中に正式Firestoreまたは詳細対戦アーカイブが変更されました。");
  }
  await operations.checkPublic(options.publicDir);
  const output = await createOutput(options.outputDir);
  const assetsDir = join(output, "assets");
  for (const [path, entry] of Object.entries(result.prepared.manifest)) {
    const content = Buffer.from(await result.prepared.get(entry.hash), "base64");
    await writeNew(assetsDir, path.slice(1), content);
  }
  await writeNew(assetsDir, "_headers", await readFile(join(ROOT, "cloudflare-data/assets/_headers")));
  // ディスクへ書いたJSONも全件ハッシュ照合します。
  const assets = { async fetch(request) {
    return new Response(await readFile(join(assetsDir, new URL(request.url).pathname.slice(1)), "utf8"));
  } };
  const local = await preserveStaticCatalog(assets, result.report);
  for (const path of Object.keys(local.catalog.manifest)) await readCatalogAsset(assets, local.catalog, path);
  await writeNew(output, "report.json", JSON.stringify(result.report, null, 2));
  return result.report;
}

async function main() {
  const [action, ...args] = process.argv.slice(2);
  if (action === "download" && args.length === 1 && args.every(Boolean)) {
    console.log(JSON.stringify(await downloadOfficialPublic(args[0]), null, 2));
    return;
  }
  if (action !== "prepare" || args.length !== 6 || !args.every(Boolean)) throw new Error(USAGE);
  const [publicDir, historyPath, adminKeysPath, serviceAccountPath, sdkDir, outputDir] = args;
  const options = { publicDir, historyPath, adminKeysPath, serviceAccountPath, sdkDir, outputDir };
  const archive = createOfficialBattleArchive({ accountId: process.env.CLOUDFLARE_ACCOUNT_ID, apiToken: process.env.CLOUDFLARE_API_TOKEN });
  const report = await withMigrationFirebase(options, db => buildOfficialAssets(options, {
    checkPublic: assertMigrationSourceCurrent, loadFirestore: () => loadOfficialFirestore(db),
    loadBattle: (keys, loadFirestore) => loadBattleMigrationSources(archive, keys, loadFirestore),
  }));
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    // SDKの詳細や原本、鍵を出力しない。失敗段階は既知の検証エラーのみ表示する。
    console.error("正式Firebase版の移行準備に失敗しました。クラウド上の原本は変更していません。");
    const known = ["移行元が変更されています。", "最新レートと移行済み計算履歴が一致しません。", "計算履歴の最終参加日が一致しません。", "正式版の大会一覧が不正です。", "準備中に正式Firestoreまたは詳細対戦アーカイブが変更されました。"];
    const message = known.find(value => error?.message?.startsWith(value));
    if (message) console.error(message);
    console.error(USAGE);
    process.exitCode = 1;
  });
}
