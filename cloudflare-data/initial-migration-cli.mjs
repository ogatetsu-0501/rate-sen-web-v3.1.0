import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { buildInitialMigrationInput } from "./initial-migration.mjs";
import { buildPreviewPublicCatalog } from "./build-public-files.mjs";
import { stageInitialMigration } from "./initial-migration-stage.mjs";
import { assertMigrationSourceCurrent } from "./initial-migration-source.mjs";
import { signInMigrationAdmin, readMigrationCredentials } from "./initial-migration-auth.mjs";

const PROJECT_ID = "beyrate-prod";
const PLAYER_FIELDS = ["management-id", "created-at", "is-rating-participant", "is-active"];

// Windows PowerShellで保存されたUTF-8 BOM付きJSONにも対応します。
async function readJson(path) {
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
}

/** Firestoreの計算属性と公開マスターを突き合わせ、認証情報は保持しません。 */
export function buildMigrationMasters(players, records, parts, notices) {
  const publicPlayers = players?.players;
  const hasPlayers = Array.isArray(publicPlayers) && !!publicPlayers.length && Array.isArray(records);
  if (!hasPlayers) throw new Error("選手マスターが不足しています。");
  // 正式管理画面のnormalizeStoredPlayerと同じ既定値を使用します。
  // 旧レコードではis-active/is-rating-participantの未設定はtrueです。
  // 登録日時だけは過去の計算に影響するため、欠落時に現在時刻で補完しません。
  const normalized = records.map(record => ({
    "management-id": String(record["management-id"] ?? ""),
    "created-at": record["created-at"],
    "is-rating-participant": record["is-rating-participant"] !== false,
    "is-active": record["is-active"] !== false,
  }));
  const byId = new Map(normalized.map(record => [record["management-id"], record]));
  const publicIds = new Set(publicPlayers.map(player => player["player-id"]));
  const missing = [...publicIds].filter(id => !byId.has(id));
  const extra = [...byId.keys()].filter(id => !publicIds.has(id));
  const invalidDates = normalized.filter(record => typeof record["created-at"] !== "string"
    || !Number.isFinite(Date.parse(record["created-at"]))).map(record => record["management-id"]);
  const differentActive = publicPlayers.filter(player => {
    const record = byId.get(player["player-id"]);
    return !!record && record["is-active"] !== player["is-active"];
  }).map(player => player["player-id"]);
  const duplicateIds = byId.size !== normalized.length || publicIds.size !== publicPlayers.length;
  const hasMismatch = !!missing.length || !!extra.length || !!invalidDates.length
    || !!differentActive.length || duplicateIds || byId.has("");
  if (hasMismatch) {
    // 氏名・UID・鍵は出さず、件数と管理IDのみで差分を特定します。
    const detail = { "public-count": publicPlayers.length, "firestore-count": normalized.length,
      "missing-in-firestore": missing, "extra-in-firestore": extra, "invalid-created-at": invalidDates,
      "different-active": differentActive, "duplicate-ids": duplicateIds, "empty-id": byId.has("") };
    throw new Error("Firestoreと公開選手マスターが一致しません。 " + JSON.stringify(detail));
  }
  return {
    players, parts, notices,
    "calculation-players": normalized.map(record => ({
      "management-id": record["management-id"], "created-at": record["created-at"],
    })),
    "rating-participant-ids": normalized.filter(record => record["is-rating-participant"])
      .map(record => record["management-id"]),
  };
}

// 既存のAES-GCM暗号文をローカルの鍵で復号します。平文や鍵を出力しません。
async function decrypt(payload, keyDocument) {
  const encodedKey = keyDocument?.keys?.[payload?.["key-id"]];
  const hasKey = typeof encodedKey === "string" && !!encodedKey;
  if (!hasKey) throw new Error("必要な復号鍵がありません。");
  const rawKey = Buffer.from(encodedKey, "base64");
  if (rawKey.length !== 32) throw new Error("AES-256鍵の長さが不正です。");
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(payload.iv, "base64") },
    key, Buffer.from(payload.ciphertext, "base64"),
  );
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain));
}

/** 最新公開バックアップを読み込み、通常の公開ファイル生成までメモリ上で検証します。 */
export async function verifyInitialMigration(publicDir, history, keyDocument, records) {
  const [index, ratingState, statistics, players, parts, notices] = await Promise.all([
    readJson(join(publicDir, "tournaments", "index.json")),
    ...["rating-state", "statistics", "players", "parts", "notices"].map(name => readJson(join(publicDir, name + ".json"))),
  ]);
  const months = {};
  const privateMonths = {};
  const monthNames = new Set(index.tournaments.map(entry => entry.month));
  for (const month of monthNames) {
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("大会開催月が不正です。");
    const source = await readJson(join(publicDir, "tournaments", month + ".json"));
    if (source.month !== month) throw new Error("月別ファイルの開催月が一致しません。");
    months[month] = source;
    privateMonths[month] = await decrypt(source["private-data"], keyDocument);
  }
  const masters = buildMigrationMasters(players, records, parts, notices);
  const input = buildInitialMigrationInput({ index, months, privateMonths, ratingState, statistics, masters, history });

  // 通常の公開生成処理を再利用します。候補revisionは1ですが実際の保存・配信はしません。
  const files = await buildPreviewPublicCatalog(input.snapshots, keyDocument, masters, {
    revision: 1, "generated-at": new Date().toISOString(),
    "rating-state": input.snapshots[0]["rating-state"], statistics,
  });
  const visibleIds = new Set(masters["rating-participant-ids"]);
  for (const snapshot of input.snapshots) {
    const tournament = snapshot.tournament;
    const id = tournament["tournament-id"];
    const month = tournament["held-on"].slice(0, 7);
    const original = months[month].tournaments[id];
    const originalPrivate = privateMonths[month].tournaments[id];
    const asset = JSON.parse(files[`/data/tournaments/${month}/${id}.json`]);
    const restored = await decrypt(asset["private-data"], keyDocument);
    const hasSamePublic = isDeepStrictEqual(asset["public-data"].matches, original.matches)
      && isDeepStrictEqual(asset["public-data"].ratings, original.ratings)
      && original.ratings.every(rating => visibleIds.has(rating["player-id"]));
    const hasSamePrivate = isDeepStrictEqual(restored.results, originalPrivate.results)
      && isDeepStrictEqual(restored["bey-entries"], originalPrivate["bey-entries"])
      && isDeepStrictEqual(restored["rating-changes-by-match"], originalPrivate["rating-changes-by-match"] ?? {})
      && restored["grants-next-placement-rating-protection"] === !!originalPrivate["grants-next-placement-rating-protection"];
    if (!hasSamePublic || !hasSamePrivate) throw new Error("大会の公開・非公開項目が変換前後で一致しません: " + id);
  }

  // 出力するのは件数だけです。生成した暗号文・原本・鍵はファイルに書き出しません。
  const report = {
    tournaments: input.snapshots.length,
    matches: input.snapshots.reduce((sum, snapshot) => sum + snapshot.matches.length, 0),
    players: records.length,
    "rating-participants": masters["rating-participant-ids"].length,
    checkpoints: history.checkpoints.length,
    "public-files": Object.keys(files).length,
  };
  return { report, input, files };
}

/** 以前の移行作業フォルダにインストール済みのfirebase-adminを使用します。 */
async function loadCalculationPlayers(serviceAccountPath, historyPath) {
  const account = await readJson(serviceAccountPath);
  if (account.project_id !== PROJECT_ID) throw new Error("対象Firestoreプロジェクトが一致しません。");
  const require = createRequire(join(dirname(resolve(historyPath)), "package.json"));
  const { initializeApp, cert, deleteApp } = require("firebase-admin/app");
  const { getFirestore } = require("firebase-admin/firestore");
  const app = initializeApp({ credential: cert(account), projectId: PROJECT_ID });
  try {
    // 必要な4属性だけを読みます。accounts、private-config、詳細対戦にはアクセスしません。
    const result = await getFirestore(app).collection("players").select(...PLAYER_FIELDS).get();
    return result.docs.map(doc => doc.data());
  } finally {
    await deleteApp(app);
  }
}

/** 引数なしの追加オプションは検証のみ。保存は明示指定した場合に限ります。 */
export function parseMigrationArguments(args) {
  const [publicDir, historyPath, keyPath, serviceAccountPath, mode, apiBaseUrl, apiKey] = args;
  const isVerify = args.length === 4;
  const isCheckSource = args.length === 5 && mode === "--check-source";
  const isStage = args.length === 7 && mode === "--stage" && !!apiBaseUrl && !!apiKey;
  const hasPaths = [publicDir, historyPath, keyPath, serviceAccountPath].every(Boolean);
  if (!hasPaths || (!isVerify && !isCheckSource && !isStage)) {
    throw new Error("Usage: node initial-migration-cli.mjs <public-dir> <history-json> <key-json> <service-account-json> [--check-source | --stage <preview-url> <firebase-api-key>]");
  }
  return { publicDir, historyPath, keyPath, serviceAccountPath, isCheckSource, isStage, apiBaseUrl, apiKey };
}

async function main() {
  const options = parseMigrationArguments(process.argv.slice(2));
  // 認証情報は保存モードの場合だけ標準入力から受け取り、ディスクには保存しません。
  const credentials = options.isStage ? await readMigrationCredentials(process.stdin) : null;
  const [history, keyDocument] = await Promise.all([readJson(options.historyPath), readJson(options.keyPath)]);
  const records = await loadCalculationPlayers(options.serviceAccountPath, options.historyPath);
  const { report, input } = await verifyInitialMigration(options.publicDir, history, keyDocument, records);
  console.table(report);
  // 保存直前は必ず最新の正式公開データと照合します。
  if (options.isCheckSource || options.isStage) {
    console.table(await assertMigrationSourceCurrent(options.publicDir));
  }
  if (!options.isStage) {
    console.log("検証成功: レート再計算・R2保存・配信は行っていません。");
    return;
  }

  // 実データ検証の成功後だけ既存スーパー管理者としてログインし、通常APIで保存します。
  const token = await signInMigrationAdmin(options.apiKey, credentials);
  const result = await stageInitialMigration(input, options.apiBaseUrl, token);
  console.table({ revision: result.revision, status: result.status, "published-revision": 0 });
  console.log("初回公開候補を保存しました。レート再計算・配信は行っていません。");
}

// テストから読み込むだけではFirestoreに接続しません。
const isMain = !!process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  main().catch(error => {
    console.error("移行検証停止:", error.message);
    process.exitCode = 1;
  });
}
