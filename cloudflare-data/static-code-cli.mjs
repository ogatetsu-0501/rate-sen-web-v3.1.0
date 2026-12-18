import { OPERATIONS_API_ROOT, OPERATION_SUFFIXES as OP_PATHS } from "./operations/operation-paths.mjs";
import { hasOperationUuid, hasOperationDigest } from "./operations/operation-plan-values.mjs";
import { printCliJson, runCliMain } from "./operations/cli-runtime.mjs";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFile, writeFile, stat } from "node:fs/promises";
import { readMigrationCredentials, signInMigrationAdmin } from "./migration/initial-migration-auth.mjs";
import { MAX_CODE, codeUpdateMessage } from "./operations/static-code-signature.mjs";

export const PREVIEW_ORIGIN = "https://beyrate-data-preview.ogatetsushop.workers.dev";
const ROOT = PREVIEW_ORIGIN + OPERATIONS_API_ROOT;
const CONFIRMATION = "PUBLISH_VERIFIED_CODE";
const MAX_BYTES = MAX_CODE / 4 * 3;

/** CLIに出せる、このモジュールで作った診断だけを区別します。 */
class StaticCodeCliError extends Error {}

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function validActive(active) {
  return typeof active?.versionId === "string" && hasOperationUuid(active.versionId)
    && typeof active?.deploymentId === "string" && hasOperationUuid(active.deploymentId);
}

function sameActive(a, b) {
  return a.versionId === b.versionId && a.deploymentId === b.deploymentId;
}

export function validBase(base) {
  return Number.isSafeInteger(base?.["expected-revision"]) && base["expected-revision"] >= 1
    && validActive(base["expected-active"]) && typeof base["catalog-digest"] === "string" && hasOperationDigest(base["catalog-digest"]);
}

export function sameBase(a, b) {
  return validBase(a) && validBase(b) && a["expected-revision"] === b["expected-revision"]
    && a["catalog-digest"] === b["catalog-digest"] && sameActive(a["expected-active"], b["expected-active"]);
}

/** 更新先は固定。失敗した応答の本文、資格情報、署名済み要求をログに出さない。 */
export async function requestVersionUpdate(token, path, body, fetcher) {
  const response = await fetcher(ROOT + path, {
    method: body ? "POST" : "GET", redirect: "error", cache: "no-store",
    headers: { authorization: "Bearer " + token, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const status = response.status;
    const suffix = Number.isInteger(status) && status >= 100 && status <= 599 ? " (HTTP " + status + ")" : "";
    throw new StaticCodeCliError("コード更新APIに失敗しました" + suffix + "。");
  }
  return response.json();
}

/** 配信するバンドルを先に固定し、事前確認では書き込みAPIを呼ばない。 */
export async function planCodeUpdate(token, bundle, fetcher = fetch) {
  if (!Buffer.isBuffer(bundle) || !bundle.length || bundle.length > MAX_BYTES) throw new StaticCodeCliError(INVALID_BUNDLE_SIZE);
  // 単一JavaScriptバンドルを想定。UTF-8でないファイルやNUL入りバイナリは拒否します。
  const source = new TextDecoder("utf-8", { fatal: true }).decode(bundle);
  if (!source.trim() || source.includes("\0")) throw new StaticCodeCliError("コードバンドルが不正です。");
  const base = await requestVersionUpdate(token, OP_PATHS.codeUpdateBase, undefined, fetcher);
  if (!validBase(base)) throw new StaticCodeCliError("基準配信版の応答が不正です。");
  return { version: 1, "expected-revision": base["expected-revision"], "expected-active": base["expected-active"],
    "catalog-digest": base["catalog-digest"], "update-token": randomUUID(), "code-digest": digest(bundle), "code-size": bundle.length };
}

function assertPlan(plan) {
  const valid = plan?.version === 1 && validBase(plan) && typeof plan["update-token"] === "string" && hasOperationUuid(plan["update-token"])
    && typeof plan["code-digest"] === "string" && hasOperationDigest(plan["code-digest"])
    && Number.isSafeInteger(plan["code-size"]) && plan["code-size"] > 0 && plan["code-size"] <= MAX_BYTES;
  if (!valid) throw new StaticCodeCliError("コード更新計画が不正です。");
}

export function assertReceipt(plan, result) {
  const valid = result?.status === "published" && result.revision === plan["expected-revision"]
    && result["catalog-digest"] === plan["catalog-digest"] && validActive(result.active)
    && result.active.versionId !== plan["expected-active"].versionId
    && result.active.deploymentId !== plan["expected-active"].deploymentId;
  if (!valid) throw new StaticCodeCliError("コード更新の確定記録が計画と一致しません。");
}

/** 明示承認、計画のコードハッシュ、現在の配信版を確認後、署名して一度だけ送信する。 */
export async function applyCodeUpdate(token, bundle, plan, encodedKey, confirmation, fetcher = fetch) {
  return applySignedCodeUpdate(token, bundle, plan, encodedKey, confirmation, CONFIRMATION, OP_PATHS.codeUpdate, codeUpdateMessage, fetcher);
}

/** 署名用途・送信先・確認文字列は呼び出し側の固定値を使用します。 */
export async function applySignedCodeUpdate(token, bundle, plan, encodedKey, confirmation, expectedConfirmation, path, signatureMessage, fetcher = fetch) {
  assertPlan(plan);
  if (confirmation !== expectedConfirmation) throw new StaticCodeCliError(MISSING_CONFIRMATION);
  if (!Buffer.isBuffer(bundle) || bundle.length !== plan["code-size"] || digest(bundle) !== plan["code-digest"]) {
    throw new StaticCodeCliError("計画作成後にコードが変更されています。");
  }
  const key = Buffer.from(encodedKey ?? "", "base64");
  if (key.length !== 32 || key.toString("base64") !== encodedKey) throw new StaticCodeCliError("コード更新用署名鍵の設定が不正です。");
  const base = await requestVersionUpdate(token, OP_PATHS.codeUpdateBase, undefined, fetcher);
  if (!sameBase(plan, base)) throw new StaticCodeCliError("計画作成後に配信版が変更されています。");
  const input = { "expected-revision": plan["expected-revision"], "expected-active": plan["expected-active"],
    "catalog-digest": plan["catalog-digest"], "update-token": plan["update-token"], code: bundle.toString("base64") };
  input.signature = createHmac("sha256", key).update(signatureMessage(input)).digest("hex");
  let result;
  try {
    result = await requestVersionUpdate(token, path, input, fetcher);
    assertReceipt(plan, result);
  } catch {
    // タイムアウト等では外部POSTが成功した可能性があるため、自動再送はしない。
    throw new StaticCodeCliError("コード更新結果を確認できません。再送せず receipt/reconcile で照合してください。");
  }
  return result;
}

/** 応答喪失時は本人の確定記録を照合し、別のコード更新を成功と誤認しない。 */
export async function readCodeReceipt(token, plan, fetcher = fetch) {
  assertPlan(plan);
  return readVersionReceipt(token, plan, fetcher);
}

/** 呼び出し元で計画形式を確認してから共通の配信記録を取得します。 */
export async function readVersionReceipt(token, plan, fetcher = fetch) {
  const result = await requestVersionUpdate(token, OP_PATHS.codeUpdateReceipt + "?token=" + encodeURIComponent(plan["update-token"]), undefined, fetcher);
  assertReceipt(plan, result);
  return result;
}

/** 確定記録と現在の実配信版、全静的JSONのハッシュを照合する。 */
export async function verifyCodeUpdate(token, plan, fetcher = fetch) {
  assertPlan(plan);
  return verifyVersionUpdate(token, plan, fetcher);
}

export async function verifyVersionUpdate(token, plan, fetcher = fetch) {
  const receipt = await readVersionReceipt(token, plan, fetcher);
  const base = await requestVersionUpdate(token, OP_PATHS.codeUpdateBase, undefined, fetcher);
  if (!validBase(base) || base["expected-revision"] !== receipt.revision || base["catalog-digest"] !== receipt["catalog-digest"]
    || !sameActive(base["expected-active"], receipt.active)) throw new StaticCodeCliError("コード更新後に別の公開が行われています。");
  const verified = await requestVersionUpdate(token, OP_PATHS.verify, { "expected-revision": receipt.revision }, fetcher);
  if (verified?.status !== "verified" || verified.revision !== receipt.revision || verified["catalog-digest"] !== receipt["catalog-digest"]
    || !Number.isSafeInteger(verified["file-count"]) || verified["file-count"] < 1) throw new StaticCodeCliError("静的JSONの配信照合に失敗しました。");
  const after = await requestVersionUpdate(token, OP_PATHS.codeUpdateBase, undefined, fetcher);
  if (!sameBase(base, after)) throw new StaticCodeCliError("照合中に配信版が変更されました。");
  return { status: "verified", revision: receipt.revision, active: receipt.active, "catalog-digest": receipt["catalog-digest"], "file-count": verified["file-count"] };
}

/** 配信要求を再送せず、実配信状態だけを照合した後、本人の確定記録を確認する。 */
export async function reconcileCodeUpdate(token, plan, fetcher = fetch) {
  assertPlan(plan);
  return reconcileVersionUpdate(token, plan, fetcher);
}

export async function reconcileVersionUpdate(token, plan, fetcher = fetch) {
  const result = await requestVersionUpdate(token, OP_PATHS.codeUpdateReconcile, { token: plan["update-token"] }, fetcher);
  assertReceipt(plan, result);
  return result;
}

export async function loadBundle(path) {
  const info = await stat(path);
  if (!info.isFile() || !info.size || info.size > MAX_BYTES) throw new StaticCodeCliError(INVALID_BUNDLE_SIZE);
  return readFile(path);
}

/** 計画が見つからない場合だけ、パスを出さずに確認先を案内します。 */
export async function readCodePlan(path, reader = readFile) {
  let source;
  try {
    source = await reader(path, "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    throw new StaticCodeCliError(MISSING_PLAN);
  }
  return JSON.parse(source.replace(/^\uFEFF/, ""));
}

const USAGE = "使用方法: node cloudflare-data/static-code-cli.mjs plan|apply|receipt|verify|reconcile <計画JSON> [バンドルJS] [PUBLISH_VERIFIED_CODE]";
const MISSING_CONFIRMATION = "コード更新の確認文字列が必要です。";
const MISSING_PLAN = "コード更新計画JSONが見つかりません。指定した計画JSONの場所を確認してください。";
const INVALID_BUNDLE_SIZE = "コードバンドルのサイズが不正です。";

export function staticCodeErrorDiagnostic(error) {
  return error instanceof StaticCodeCliError
    ? error.message
    : "コード更新操作を確認できません。applyの結果が不明な場合は再送せずreceipt/verify/reconcileで照合してください。";
}

async function main(argv) {
  const [command, planPath, bundlePath, confirmation] = argv;
  const hasBundle = command === "plan" || command === "apply";
  if (!["plan", "apply", "receipt", "verify", "reconcile"].includes(command) || !planPath || (hasBundle && !bundlePath)) {
    throw new StaticCodeCliError(USAGE);
  }
  if (command === "apply" && confirmation !== CONFIRMATION) throw new StaticCodeCliError(MISSING_CONFIRMATION);
  const credentials = await readMigrationCredentials(process.stdin);
  const token = await signInMigrationAdmin(process.env.FIREBASE_WEB_API_KEY, credentials);
  let result;
  if (command === "plan") {
    result = await planCodeUpdate(token, await loadBundle(bundlePath));
    await writeFile(planPath, JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  } else {
    const plan = await readCodePlan(planPath);
    if (command === "apply") result = await applyCodeUpdate(token, await loadBundle(bundlePath), plan, process.env.STATIC_CODE_UPDATE_KEY, confirmation);
    else if (command === "receipt") result = await readCodeReceipt(token, plan);
    else if (command === "verify") result = await verifyCodeUpdate(token, plan);
    else result = await reconcileCodeUpdate(token, plan);
  }
  printCliJson(result);
}

await runCliMain(import.meta.url, main, error => { console.error(staticCodeErrorDiagnostic(error)); process.exitCode = 1; });
