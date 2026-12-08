import { OPERATION_SUFFIXES as OP_PATHS } from "./operations/operationPaths.mjs";
import { readFile } from "node:fs/promises";
import { createHmac } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { readMigrationCredentials, signInMigrationAdmin } from "./migration/initial-migration-auth.mjs";
import { requestVersionUpdate } from "./static-code-cli.mjs";
import { OFFICIAL_BOOTSTRAP_CONFIRMATION, officialBootstrapMessage } from "./operations/official-bootstrap-signature.mjs";

const PATH = OP_PATHS.officialBootstrap;
const DIGEST = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function validReport(report) {
  return report?.status === "prepared" && report.revision === 1
    && DIGEST.test(report["catalog-digest"] ?? "") && Number.isSafeInteger(report["file-count"]) && report["file-count"] >= 1;
}

function validActive(active) {
  return UUID.test(active?.versionId ?? "") && UUID.test(active?.deploymentId ?? "");
}

/** 実配信の照合結果がローカル生成時のレポートと一致することを確認します。 */
export async function inspectOfficialDeployment(token, report, fetcher = fetch) {
  if (!validReport(report)) throw new Error("初回生成レポートが不正です。");
  const checked = await requestVersionUpdate(token, PATH, undefined, fetcher);
  const active = checked?.["expected-active"];
  const valid = checked?.status === "verified" && checked.revision === 1 && validActive(active)
    && checked["catalog-digest"] === report["catalog-digest"] && checked["file-count"] === report["file-count"];
  if (!valid) throw new Error("実配信版と初回生成レポートが一致しません。");
  return { status: "verified", revision: 1, "expected-active": active, "catalog-digest": checked["catalog-digest"], "file-count": checked["file-count"] };
}

/** 登録直前に再照合し、別保管した署名鍵で一度だけ要求します。 */
export async function applyOfficialRegistration(token, report, plan, encodedKey, confirmation, fetcher = fetch) {
  if (confirmation !== OFFICIAL_BOOTSTRAP_CONFIRMATION) throw new Error("初回登録の確認文字列が必要です。");
  const key = Buffer.from(encodedKey.trim(), "base64");
  if (key.length !== 32 || key.toString("base64") !== encodedKey.trim()) throw new Error("独立署名鍵の形式が不正です。");
  const checked = await inspectOfficialDeployment(token, report, fetcher);
  if (!isDeepStrictEqual(plan, checked)) throw new Error("初回登録計画と実配信が一致しません。");
  const input = { "expected-active": checked["expected-active"], "catalog-digest": checked["catalog-digest"], confirmation };
  input.signature = createHmac("sha256", key).update(officialBootstrapMessage(input)).digest("hex");
  try {
    const receipt = await requestVersionUpdate(token, PATH, input, fetcher);
    const valid = receipt?.status === "registered" && receipt.revision === 1
      && isDeepStrictEqual(receipt.active, checked["expected-active"]) && receipt["catalog-digest"] === checked["catalog-digest"]
      && receipt["file-count"] === checked["file-count"];
    if (!valid) throw new Error("初回登録結果が不正です。");
    return receipt;
  } catch {
    throw new Error("初回登録結果を確認できません。再送せずverifyで確定状態を確認してください。");
  }
}

/** DO確定後の実配信を再照合します。登録要求の再送は行いません。 */
export async function verifyOfficialRegistration(token, report, fetcher = fetch) {
  if (!validReport(report)) throw new Error("初回生成レポートが不正です。");
  const checked = await requestVersionUpdate(token, OP_PATHS.verify, { "expected-revision": 1 }, fetcher);
  if (checked?.status !== "verified" || checked.revision !== 1 || checked["catalog-digest"] !== report["catalog-digest"]
    || checked["file-count"] !== report["file-count"]) throw new Error("初回登録済み配信の照合に失敗しました。");
  return checked;
}

// 診断結果には既知の固定メッセージだけを採用し、応答本文・資格情報を出力しません。
const SAFE_REASONS = new Set([
  "認証入力が大きすぎます。",
  "認証入力の形式が不正です。",
  "管理者ログインIDとパスワードが必要です。",
  "Firebase認証設定が不正です。",
  "Firebase認証の応答が不正です。",
  "Firebase IDトークンが必要です。",
  "Firebase IDトークンの形式が不正です。",
  "Firebase署名アルゴリズムが不正です。",
  "Firebase公開鍵を取得できません。",
  "Firebase公開鍵が一致しません。",
  "Firebase IDトークンの署名が不正です。",
  "Firebase IDトークンの発行元・有効期限が不正です。",
  "管理者権限の読み取りに失敗しました。",
  "有効な管理者アカウントではありません。",
  "スーパー管理者権限が必要です。",
  "詳細対戦分析の暗号鍵を取得できません。",
  "詳細対戦分析の暗号鍵が不足しています。",
  "管理専用鍵の設定が不足しています。",
  "管理専用鍵または一般用鍵の設定が不正です。",
  "管理専用鍵と一般用鍵は分離してください。",
  "管理専用復号鍵が見つかりません。",
  "管理専用JSONの暗号化形式が不正です。",
  "初回生成レポートが不正です。",
  "実配信版と初回生成レポートが一致しません。",
  "初回配備の固定カタログが設定されていません。",
  "初回公開状態は既に登録済みです。",
  "公開制御の設定が不足しています。",
  "公開状態を更新できません。",
  "Cloudflareプレビュー用の認証設定が不足しています。",
  "Cloudflareバージョン操作の応答が不正です。",
  "単一の配信中Workerバージョンを確認できません。",
  "静的データの読み取り設定が不足しています。",
  "確定済み静的JSONを取得できません。",
  "確定済み静的データ一覧が一致しません。",
  "静的データ一覧が不正です。",
  "確定済み静的JSONの内容が一致しません。",
  "初回配備の必須JSONが不足しています。",
  "初回大会一覧の公開番号が不正です。",
  "照合中に配信状態が変更されました。",
  "Too many subrequests.",
  'Invalid redirect value. Use "follow" or "manual". To use "error", enable the fetch_redirect_error compatibility flag.',
]);

function safeReason(message) {
  const isKnown = SAFE_REASONS.has(message)
    || typeof message === "string" && /^(?:管理者ログイン|Cloudflareバージョン操作)に失敗しました \(HTTP [1-5][0-9]{2}\)。$/.test(message);
  return isKnown ? message : "詳細非公開のエラーです。";
}

/** 診断は既存の照合処理を再利用し、WorkerへはGETだけを送信します。 */
export async function diagnoseOfficialDeployment(report, readCredentials, apiKey, fetcher = fetch) {
  let stage = "credentials";
  let httpStatus;
  let workerReason;
  let runtimeCode;
  try {
    const credentials = await readCredentials();
    stage = "firebase-sign-in";
    const token = await signInMigrationAdmin(apiKey, credentials, fetcher);
    stage = "worker-bootstrap";
    const checked = await inspectOfficialDeployment(token, report, async (url, options) => {
      const response = await fetcher(url, options);
      httpStatus = response.status;
      if (!response.ok) {
        const text = await response.clone().text();
        try {
          workerReason = safeReason(JSON.parse(text)?.error);
        } catch {
          // CloudflareのHTMLエラーは既知の実行制限コードだけ記録します。
          runtimeCode = /\b1102\b/.test(text) ? "1102" : undefined;
          workerReason = "JSON以外のエラー応答です。";
        }
      }
      return response;
    });
    return checked;
  } catch (error) {
    const result = { status: "failed", stage, reason: workerReason ?? safeReason(error?.message) };
    if (stage === "worker-bootstrap") result["firebase-sign-in"] = "ok";
    if (httpStatus) result["worker-http-status"] = httpStatus;
    if (runtimeCode) result["worker-runtime-code"] = runtimeCode;
    return result;
  }
}

async function readJson(path) {
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
}

async function main() {
  const [action, reportPath, planPath, keyPath, confirmation] = process.argv.slice(2);
  const args = process.argv.slice(2);
  const valid = args.every(Boolean) && ((action === "inspect" || action === "verify" || action === "diagnose") && args.length === 2
    || action === "plan" && args.length === 3 || action === "apply" && args.length === 5);
  if (!valid) throw new Error("初回登録CLIの引数が不正です。");
  const report = await readJson(reportPath);
  if (action === "diagnose") {
    const diagnostic = await diagnoseOfficialDeployment(report, () => readMigrationCredentials(process.stdin), process.env.FIREBASE_WEB_API_KEY);
    console.log(JSON.stringify(diagnostic, null, 2));
    if (diagnostic.status === "failed") process.exitCode = 1;
    return;
  }
  const credentials = await readMigrationCredentials(process.stdin);
  const token = await signInMigrationAdmin(process.env.FIREBASE_WEB_API_KEY, credentials);
  let result;
  if (action === "verify") result = await verifyOfficialRegistration(token, report);
  else if (action === "apply") result = await applyOfficialRegistration(token, report, await readJson(planPath), await readFile(keyPath, "utf8"), confirmation);
  else {
    result = await inspectOfficialDeployment(token, report);
    if (action === "plan") {
      const { writeFile } = await import("node:fs/promises");
      await writeFile(planPath, JSON.stringify(result, null, 2), { flag: "wx", mode: 0o600 });
    }
  }
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    console.error("初回登録の確認に失敗しました。applyの結果が不明な場合は再送せずverifyを実行してください。");
    process.exitCode = 1;
  });
}
