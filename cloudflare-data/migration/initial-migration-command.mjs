import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { stageInitialMigration } from "../legacy/initial-migration-stage.mjs";
import { readJson, verifyInitialMigration } from "./verify-initial-migration.mjs";
import { assertMigrationSourceCurrent } from "./initial-migration-source.mjs";
import { signInMigrationAdmin, readMigrationCredentials } from "./initial-migration-auth.mjs";

const USAGE = "Usage: node initial-migration-cli.mjs <public-dir> <history-json> <key-json> <service-account-json> [--check-source | --stage <preview-url> <firebase-api-key>]";
const PROJECT_MISMATCH = "対象Firestoreプロジェクトが一致しません。";
const MISSING_HISTORY = "移行履歴JSONが見つかりません。history-json の指定を確認してください。";
const MISSING_KEY = "移行用鍵JSONが見つかりません。key-json の指定を確認してください。";
const PROJECT_ID = "beyrate-prod";
const PLAYER_FIELDS = ["management-id", "created-at", "is-rating-participant", "is-active"];

/** 以前の移行作業フォルダにインストール済みのfirebase-adminを使用します。 */
async function loadCalculationPlayers(serviceAccountPath, historyPath) {
  const account = await readJson(serviceAccountPath);
  if (account.project_id !== PROJECT_ID) throw new Error(PROJECT_MISMATCH);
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
    throw new Error(USAGE);
  }
  return { publicDir, historyPath, keyPath, serviceAccountPath, isCheckSource, isStage, apiBaseUrl, apiKey };
}

/** 入力ファイルがない場合だけ、パスを出さずに対応する引数を案内します。 */
export function readInitialMigrationInputs(options, reader = readJson) {
  async function readInput(path, message) {
    try {
      return await reader(path);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      throw new Error(message);
    }
  }
  return Promise.all([
    readInput(options.historyPath, MISSING_HISTORY),
    readInput(options.keyPath, MISSING_KEY),
  ]);
}

const SAFE_DIAGNOSTICS = new Set([USAGE, PROJECT_MISMATCH, MISSING_HISTORY, MISSING_KEY]);

export function initialMigrationDiagnostic(error) {
  if (error instanceof Error && SAFE_DIAGNOSTICS.has(error.message)) return error.message;
  if (error instanceof SyntaxError) return "入力JSONの形式を確認してください。";
  return "入力ファイルと接続先を確認してください。保存結果が不明な場合は再送せず、候補の状態を照合してください。";
}

export async function runInitialMigrationCli() {
  const options = parseMigrationArguments(process.argv.slice(2));
  // 認証情報は保存モードの場合だけ標準入力から受け取り、ディスクには保存しません。
  const credentials = options.isStage ? await readMigrationCredentials(process.stdin) : null;
  const [history, keyDocument] = await readInitialMigrationInputs(options);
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
