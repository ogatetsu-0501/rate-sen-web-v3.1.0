import { readFile, realpath, mkdir, writeFile } from "node:fs/promises";
import { dirname, basename, resolve, relative, isAbsolute, join, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { verifyInitialMigration } from "./migration/verify-initial-migration.mjs";
import { assertMigrationSourceCurrent, readOfficialPublicJson, INDEX_PATH, MASTER_PATHS } from "./migration/initial-migration-source.mjs";
import { withMigrationFirebase } from "./player-auth-migration-cli.mjs";
import { decodePlayer, DISPLAY_FIELDS, toStaticDisplayPlayer } from "./players/static-player-master.mjs";
import { loadBattleMigrationSources } from "./legacy/static-battle-migration.mjs";
import { createOfficialBattleArchive } from "./migration/official-battle-archive.mjs";
import { prepareOfficialStaticMigration } from "./migration/official-static-migration.mjs";
import { migrationDigest } from "./migration/static-migration-digest.mjs";
import { preserveStaticCatalog, readCatalogAsset } from "./storage/static-data-catalog.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// 外部SDKの任意メッセージは表示せず、既知の検証理由だけを固定文言で返します。
const SAFE_REASONS = [
  ["選手原本の型が不正", "選手原本に想定外の型があります。"],
  ["選手の文字列項目が不正", "選手原本の文字列項目が不正です。"],
  ["選手の設定項目が不正", "選手原本の真偽値項目が不正です。"],
  ["選手原本のIDまたは必須項目が不正", "選手IDまたは必須項目が不正です。"],
  ["ログイン設定に旧形式または有効状態の欠損", "旧ログイン設定または有効状態の欠損があります。"],
  ["正式Firestoreの移行前状態が不正", "認証移行状態または一般鍵が不正です。"],
  ["Firestoreと公開選手マスターが一致しません", "Firestoreと公開選手マスターが一致しません。"],
  ["選手の公開名・計算属性・確定原本が一致", "選手表示名・計算属性が一致しません。"],
  ["選手原本が不正", "選手原本が不正です。"],
  ["移行用選手表示原本が不正", "選手表示原本が不正です。"],
  ["移行元が変更されています", "正式公開JSONが変更されています。"],
  ["移行元JSONの取得失敗", "正式公開JSONの取得に失敗しました。"],
  ["最新レートと移行済み計算履歴が一致", "最新レートと履歴が一致しません。"],
  ["計算履歴の最終参加日が一致", "最終参加日が一致しません。"],
  ["必要な復号鍵がありません", "旧大会の復号鍵が不足しています。"],
  ["管理専用鍵と一般用鍵は分離", "管理鍵と一般鍵が重複しています。"],
  ["管理専用鍵または一般用鍵の設定が不正", "暗号鍵の設定が不正です。"],
  ["詳細対戦アーカイブの一覧応答が不正です。result", "詳細対戦R2の一覧データまたは原本パスが不正です。"],
  ["詳細対戦アーカイブの一覧応答が不正です。pagination", "詳細対戦R2のページ情報の型が不正です。"],
  ["詳細対戦アーカイブの一覧応答が不正です。incomplete", "詳細対戦R2の一覧の終端または次ページが確認できません。"],
  ["詳細対戦アーカイブの一覧応答が不正", "詳細対戦R2の一覧応答形式が不正です。"],
  ["詳細対戦アーカイブの一覧を取得できません", "詳細対戦R2の一覧取得に失敗しました。"],
  ["詳細対戦アーカイブの取得に失敗", "詳細対戦R2の原本取得に失敗しました。"],
  ["詳細対戦の同一投稿IDで内容が一致しません", "詳細対戦の重複原本が不一致です。"],
  ["詳細対戦アーカイブの通信に失敗", "詳細対戦R2への通信に失敗しました。"],
  ["詳細対戦アーカイブのJSON解析に失敗", "詳細対戦R2の応答をJSONとして解析できません。"],
  ["詳細対戦アーカイブのバージョンが不正", "詳細対戦アーカイブのバージョンが不正です。"],
  ["旧詳細対戦アーカイブが不正", "旧詳細対戦アーカイブの復号後の形式が不正です。"],
  ["詳細対戦v2アーカイブが不正", "詳細対戦v2アーカイブの形式が不正です。"],
  ["詳細対戦v2の投稿参照が不正", "詳細対戦v2の投稿参照が不正です。"],
  ["詳細対戦v2の投稿参照が一致しません", "詳細対戦v2の投稿IDまたは日時が一致しません。"],
  ["詳細対戦v3一覧が不正", "詳細対戦v3一覧が不正です。"],
  ["詳細対戦v3の原本が不足", "詳細対戦v3の原本が不足しています。"],
  ["詳細対戦v3の原本パスが不正", "詳細対戦v3の原本パスが不正です。"],
  ["詳細対戦v3の取得位置が不正", "詳細対戦v3のページ取得位置が不正です。"],
  ["詳細対戦投稿の形式または所有者が不正", "詳細対戦投稿の必須項目・型・所有者・シュート数・決まり手のいずれかが不正です。"],
  ["同一移行元で投稿IDが重複", "同一移行元で投稿IDが重複しています。"],
  ["詳細対戦の移行元が不正", "詳細対戦の移行元が不正です。"],
  ["詳細対戦分析の暗号鍵が不正", "詳細対戦の復号鍵が不足または不正です。"],
  ["詳細対戦原本を検証できません", "詳細対戦v3原本の復号または検証に失敗しました。"],
  ["暗号化形式が不正", "詳細対戦の暗号化形式が不正です。"],
  ["準備中に正式Firestoreまたは詳細対戦アーカイブが変更", "取得中に原本が更新されました。"],
];
const SAFE_CODES = new Set(["ENOENT", "EEXIST", "EACCES", "EPERM", "MODULE_NOT_FOUND", "ERR_MODULE_NOT_FOUND", 3, 4, 5, 7, 8, 9, 10, 13, 14, 16]);

class MigrationStageError extends Error {
  constructor(stage, cause) {
    super("移行工程で停止しました。", { cause });
    this.stage = stage;
  }
}

/** 工程を明示し、内側で判明した失敗箇所を保持します。 */
export async function runMigrationStage(stage, operation) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof MigrationStageError) throw error;
    throw new MigrationStageError(stage, error);
  }
}

const SAFE_ERROR_NAMES = new Set(["TypeError", "SyntaxError", "OperationError", "DataError", "InvalidCharacterError", "EncodingError", "AbortError", "TimeoutError"]);
const SAFE_NETWORK_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET", "ERR_INVALID_CHAR", "CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "SELF_SIGNED_CERT_IN_CHAIN", "DEPTH_ZERO_SELF_SIGNED_CERT"]);

export function safeMigrationDiagnostic(error) {
  const cause = error instanceof MigrationStageError ? error.cause : error;
  const reason = SAFE_REASONS.find(([prefix]) => typeof cause?.message === "string" && cause.message.startsWith(prefix));
  const result = { stage: error instanceof MigrationStageError ? error.stage : "arguments-or-download", reason: reason?.[1] ?? "未分類のエラー。工程を確認してください。" };
  if (SAFE_CODES.has(cause?.code)) result.code = cause.code;
  // 外部のメッセージ・URL・トークン・原本は出さず、列挙済み分類だけを返します。
  if (["get", "list"].includes(cause?.archiveOperation)) result.operation = cause.archiveOperation;
  if (Number.isInteger(cause?.httpStatus) && cause.httpStatus >= 100 && cause.httpStatus <= 599) result["http-status"] = cause.httpStatus;
  const nested = cause?.cause;
  const networkCode = [cause?.code, nested?.code, nested?.cause?.code].find(code => SAFE_NETWORK_CODES.has(code));
  if (networkCode) result["network-code"] = networkCode;
  const errorName = [cause?.name, nested?.name].find(name => SAFE_ERROR_NAMES.has(name));
  if (errorName) result["error-type"] = errorName;
  return result;
}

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

// 表示属性だけを読み取り、既存デコーダの表示項目の既定値・検証を再利用します。
export function decodeSdkPlayer(doc) {
  const data = doc.data();
  const fields = {};
  for (const field of DISPLAY_FIELDS) {
    if (!Object.hasOwn(data, field)) continue;
    const value = data[field];
    if (typeof value === "string") fields[field] = { stringValue: value };
    else if (typeof value === "boolean") fields[field] = { booleanValue: value };
    else throw new Error("選手原本の型が不正です。");
  }
  return toStaticDisplayPlayer(decodePlayer({ name: "players/" + doc.id, fields }));
}

async function loadOfficialFirestore(db) {
  return db.runTransaction(async tx => {
    const [players, battles, keys, mode, registry] = await Promise.all([
      tx.get(db.collection("players").select(...DISPLAY_FIELDS)), tx.get(db.collection("battle-analysis-batches")),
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
  await runMigrationStage("official-public-check", () => operations.checkPublic(options.publicDir));
  const [history, adminKeys] = await runMigrationStage("local-input", () => Promise.all([
    readJson(options.historyPath), readJson(options.adminKeysPath),
  ]));
  const first = await runMigrationStage("firestore-read", () => operations.loadFirestore());
  const verified = await runMigrationStage("tournament-rating-validation", () => verifyInitialMigration(options.publicDir, history, first.keys, first.players));
  const battle = await runMigrationStage("battle-archive-read", () => operations.loadBattle(first.keys, async () => first.batches));
  const result = await runMigrationStage("static-conversion", () => prepareOfficialStaticMigration(verified, first.players, battle, first.keys, adminKeys));
  await runMigrationStage("source-recheck", async () => {
    const latest = await operations.loadFirestore();
    const latestBattle = await operations.loadBattle(latest.keys, async () => latest.batches);
    if (await migrationDigest(first) !== await migrationDigest(latest) || !isDeepStrictEqual(battle, latestBattle)) {
      throw new Error("準備中に正式Firestoreまたは詳細対戦アーカイブが変更されました。");
    }
    await operations.checkPublic(options.publicDir);
  });
  const sourceCheckedAt = new Date().toISOString();
  return runMigrationStage("local-assets-write", async () => {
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
    result.report["source-checked-at"] = sourceCheckedAt;
    await writeNew(output, "report.json", JSON.stringify(result.report, null, 2));
    return result.report;
  });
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
  const archive = await runMigrationStage("cloudflare-config", () => createOfficialBattleArchive({ accountId: process.env.CLOUDFLARE_ACCOUNT_ID, apiToken: process.env.CLOUDFLARE_API_TOKEN }));
  const report = await runMigrationStage("firebase-sdk-init", () => withMigrationFirebase(options, db => buildOfficialAssets(options, {
    checkPublic: assertMigrationSourceCurrent, loadFirestore: () => loadOfficialFirestore(db),
    loadBattle: (keys, loadFirestore) => loadBattleMigrationSources(archive, keys, loadFirestore, (stage, operation) => runMigrationStage("battle-archive-read/" + stage, operation)),
  })));
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    // SDKの詳細や原本、鍵を出力しない。失敗段階は既知の検証エラーのみ表示する。
    console.error("正式Firebase版の移行準備に失敗しました。クラウド上の原本は変更していません。");
    console.error(JSON.stringify(safeMigrationDiagnostic(error), null, 2));
    if (error?.message === USAGE) console.error(USAGE);
    process.exitCode = 1;
  });
}
