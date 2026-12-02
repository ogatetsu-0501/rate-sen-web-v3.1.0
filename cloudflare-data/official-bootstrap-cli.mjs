import { readFile } from "node:fs/promises";
import { createHmac } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { readMigrationCredentials, signInMigrationAdmin } from "./initial-migration-auth.mjs";
import { requestVersionUpdate } from "./static-code-cli.mjs";
import { OFFICIAL_BOOTSTRAP_CONFIRMATION, officialBootstrapMessage } from "./official-bootstrap-signature.mjs";

const PATH = "/static-migration/official-bootstrap";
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
  const checked = await requestVersionUpdate(token, "/static-migration/verify", { "expected-revision": 1 }, fetcher);
  if (checked?.status !== "verified" || checked.revision !== 1 || checked["catalog-digest"] !== report["catalog-digest"]
    || checked["file-count"] !== report["file-count"]) throw new Error("初回登録済み配信の照合に失敗しました。");
  return checked;
}

async function readJson(path) {
  return JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
}

async function main() {
  const [action, reportPath, planPath, keyPath, confirmation] = process.argv.slice(2);
  const args = process.argv.slice(2);
  const valid = args.every(Boolean) && ((action === "inspect" || action === "verify") && args.length === 2
    || action === "plan" && args.length === 3 || action === "apply" && args.length === 5);
  if (!valid) throw new Error("初回登録CLIの引数が不正です。");
  const report = await readJson(reportPath);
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
