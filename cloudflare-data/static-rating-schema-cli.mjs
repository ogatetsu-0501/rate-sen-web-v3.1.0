import { createHmac, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readMigrationCredentials, signInMigrationAdmin } from "./initial-migration-auth.mjs";
import { requestVersionUpdate, validBase, sameBase } from "./static-code-cli.mjs";
import { RATING_SCHEMA_CONFIRMATION, RATING_SCHEMA_FIELDS, ratingSchemaMessage } from "./static-rating-schema-signature.mjs";

const PATH = "/static/rating-schema";
const DIGEST = /^[a-f0-9]{64}$/;

/** 計画と照合結果だけを保存します。認証情報や復号済み原本は出力しません。 */
function assertReport(report) {
  const valid = validBase(report) && ["rating-digest", "history-digest", "unchanged-digest"].every(field => DIGEST.test(report[field] ?? ""))
    && ["public-count", "history-count", "file-count"].every(field => Number.isSafeInteger(report[field]) && report[field] >= 0)
    && report["file-count"] > 0;
  if (!valid) throw new Error("レート形式移行の照合情報が不正です。");
}

export async function planRatingSchema(token, fetcher = fetch) {
  const report = await requestVersionUpdate(token, PATH, undefined, fetcher);
  assertReport(report);
  return { ...report, "update-token": randomUUID() };
}

export async function applyRatingSchema(token, plan, keyText, confirmation, fetcher = fetch) {
  assertReport(plan);
  if (confirmation !== RATING_SCHEMA_CONFIRMATION) throw new Error("移行の確認文字列が必要です。");
  const key = Buffer.from(keyText ?? "", "base64");
  if (key.length !== 32 || key.toString("base64") !== keyText) throw new Error("運用者署名鍵が不正です。");
  const current = await requestVersionUpdate(token, PATH, undefined, fetcher);
  assertReport(current);
  if (!sameBase(plan, current) || !RATING_SCHEMA_FIELDS.filter(field => field !== "expected-active").every(field => current[field] === plan[field])) {
    throw new Error("計画作成後に公開版が変更されました。");
  }
  const input = { ...Object.fromEntries(RATING_SCHEMA_FIELDS.map(field => [field, plan[field]])),
    "update-token": plan["update-token"], confirmation };
  input.signature = createHmac("sha256", key).update(ratingSchemaMessage(input)).digest("hex");
  try {
    return await requestVersionUpdate(token, PATH, input, fetcher);
  } catch {
    throw new Error("移行結果が不明です。再送せず verify で確認してください。配信結果不明の場合は既存の reconcile API を使用します。");
  }
}

/** 平文の照合値・変更対象外の全ファイルと実配信版の全件ハッシュを確認します。 */
export async function verifyRatingSchema(token, plan, fetcher = fetch) {
  assertReport(plan);
  const report = await requestVersionUpdate(token, PATH, undefined, fetcher);
  assertReport(report);
  const expected = plan["expected-revision"] + (plan["public-count"] || plan["history-count"] ? 1 : 0);
  if (report["expected-revision"] !== expected || report["public-count"] || report["history-count"]
    || !["rating-digest", "history-digest", "unchanged-digest", "file-count"].every(field => report[field] === plan[field])) {
    throw new Error("移行後の数値・ファイル一覧または欠席回数が計画と一致しません。");
  }
  const verified = await requestVersionUpdate(token, "/static-migration/verify", { "expected-revision": expected }, fetcher);
  if (verified.status !== "verified" || verified.revision !== expected
    || verified["catalog-digest"] !== report["catalog-digest"] || verified["file-count"] !== plan["file-count"]) {
    throw new Error("実配信JSONの全件照合に失敗しました。");
  }
  const after = await requestVersionUpdate(token, "/static/code-update/base", undefined, fetcher);
  if (!sameBase(report, after)) throw new Error("照合中に公開版が変更されました。");
  return { ...verified, "public-count": 0, "history-count": 0,
    "rating-digest": report["rating-digest"], "history-digest": report["history-digest"], "unchanged-digest": report["unchanged-digest"] };
}

async function main() {
  const [command, planPath, confirmation] = process.argv.slice(2);
  if (!["plan", "apply", "verify"].includes(command) || !planPath) throw new Error("使用方法: node cloudflare-data/static-rating-schema-cli.mjs plan|apply|verify <計画JSON> [REMOVE_VERIFIED_ABSENCE_COUNTS]");
  const credentials = await readMigrationCredentials(process.stdin);
  const token = await signInMigrationAdmin(process.env.FIREBASE_WEB_API_KEY, credentials);
  if (command === "plan") {
    const plan = await planRatingSchema(token);
    await writeFile(planPath, JSON.stringify(plan, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    console.log(JSON.stringify(plan, null, 2));
    return;
  }
  const plan = JSON.parse((await readFile(planPath, "utf8")).replace(/^\uFEFF/, ""));
  const result = command === "apply" ? await applyRatingSchema(token, plan, process.env.STATIC_CODE_UPDATE_KEY, confirmation)
    : await verifyRatingSchema(token, plan);
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { await main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
