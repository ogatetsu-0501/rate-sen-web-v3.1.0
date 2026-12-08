import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readMigrationCredentials, signInMigrationAdmin } from "./migration/initial-migration-auth.mjs";
import { requestVersionUpdate } from "./static-code-cli.mjs";
import { MIGRATION_CONFIRMATION } from "./legacy/static-initial-publication.mjs";

const PATH = "/static-migration";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const DIGEST = /^[a-f0-9]{64}$/;
const COUNTS = ["tournament-count", "player-count", "file-count", "battle-count", "battle-event-count", "battle-unindexed-count"];

/** dry-run応答は必要な公開情報だけを取り出し、管理原本や認証情報は計画に保存しません。 */
function normalizeDryRun(value, revision) {
  const active = value?.["expected-active"];
  const counts = value?.["battle-source-counts"];
  const archives = value?.["battle-archive-present"];
  const validCounts = !!counts && typeof counts === "object" && !Array.isArray(counts)
    && Object.values(counts).every(count => Number.isSafeInteger(count) && count >= 0);
  const validArchives = !!archives && typeof archives === "object" && !Array.isArray(archives)
    && Object.values(archives).every(present => typeof present === "boolean");
  const valid = value?.status === "dry-run" && value.revision === revision
    && Number.isSafeInteger(revision) && revision >= 1 && revision < Number.MAX_SAFE_INTEGER
    && value["target-revision"] === revision + 1 && value["legacy-frozen"] === true
    && UUID.test(active?.versionId ?? "") && UUID.test(active?.deploymentId ?? "")
    && DIGEST.test(value["source-digest"] ?? "") && validCounts && validArchives
    && COUNTS.every(field => Number.isSafeInteger(value[field]) && value[field] >= 0)
    && value["file-count"] >= 1 && value["ready-for-cutover"] === false;
  if (!valid) throw new Error("移行前照合または旧経路の停止条件が不正です。");
  return { status: "dry-run", revision, "target-revision": revision + 1,
    "expected-active": { versionId: active.versionId, deploymentId: active.deploymentId },
    "source-digest": value["source-digest"], "legacy-frozen": true,
    ...Object.fromEntries(COUNTS.map(field => [field, value[field]])),
    "battle-source-counts": counts, "battle-archive-present": archives, "ready-for-cutover": false };
}

export async function planStaticMigration(token, revision, fetcher = fetch) {
  if (!Number.isSafeInteger(revision) || revision < 1 || revision >= Number.MAX_SAFE_INTEGER) throw new Error("旧公開リビジョンが不正です。");
  const dryRun = await requestVersionUpdate(token, PATH + "/dry-run", { "expected-revision": revision }, fetcher);
  return { version: 1, "migration-token": randomUUID(), ...normalizeDryRun(dryRun, revision) };
}

function assertPlan(plan) {
  if (plan?.version !== 1 || !UUID.test(plan["migration-token"] ?? "")) throw new Error("初回静的移行計画が不正です。");
  return normalizeDryRun(plan, plan.revision);
}

/** 明示承認と最新dry-runの完全一致を必須にし、移行を1度だけ要求します。 */
export async function applyStaticMigration(token, plan, confirmation, fetcher = fetch) {
  const expected = assertPlan(plan);
  if (confirmation !== MIGRATION_CONFIRMATION) throw new Error("初回静的移行の確認文字列が必要です。");
  const result = await requestVersionUpdate(token, PATH + "/dry-run", { "expected-revision": plan.revision }, fetcher);
  if (!isDeepStrictEqual(expected, normalizeDryRun(result, plan.revision))) throw new Error("移行計画作成後に原本が変更されています。");
  try {
    const receipt = await requestVersionUpdate(token, PATH + "/apply", {
      "expected-revision": plan.revision, "expected-active": expected["expected-active"],
      "source-digest": expected["source-digest"], "migration-token": plan["migration-token"], confirmation,
    }, fetcher);
    const valid = receipt?.status === "published" && receipt.revision === expected["target-revision"]
      && receipt["source-revision"] === expected.revision && receipt["file-count"] === expected["file-count"]
      && DIGEST.test(receipt["catalog-digest"] ?? "");
    if (!valid) throw new Error("確定結果が不正です。");
    return { status: receipt.status, revision: receipt.revision, "source-revision": receipt["source-revision"],
      "file-count": receipt["file-count"], "catalog-digest": receipt["catalog-digest"] };
  } catch {
    // 外部配信要求が既に成功した可能性があるため、再送は行いません。
    throw new Error("初回移行結果を確認できません。再送せず確定版・予約状態を調査してください。");
  }
}

async function main() {
  const args = process.argv.slice(2);
  const [action, planPath, value] = args;
  const valid = args.length === 3 && args.every(Boolean)
    && (action === "plan" && /^\d+$/.test(value) || action === "apply" && value === MIGRATION_CONFIRMATION);
  if (!valid) throw new Error("Usage: node static-migration-cli.mjs plan <plan-json> <legacy-revision> | apply <plan-json> PUBLISH_VERIFIED_STATIC_MIGRATION");
  const credentials = await readMigrationCredentials(process.stdin);
  const token = await signInMigrationAdmin(process.env.FIREBASE_WEB_API_KEY, credentials);
  let result;
  if (action === "plan") {
    result = await planStaticMigration(token, Number(value));
    await writeFile(planPath, JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  } else {
    const plan = JSON.parse((await readFile(planPath, "utf8")).replace(/^\uFEFF/, ""));
    result = await applyStaticMigration(token, plan, value);
  }
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    console.error("初回静的移行を確認できません。apply後の失敗は自動再送せず、現在の配信版と予約状態を照合してください。");
    process.exitCode = 1;
  });
}
