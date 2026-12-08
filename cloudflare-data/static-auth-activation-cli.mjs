import { OPERATION_SUFFIXES as OP_PATHS } from "./operations/operationPaths.mjs";
import { hasOperationUuid, hasOperationDigest } from "./operations/operationPlanValues.mjs";
import { createHmac, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { readMigrationCredentials, signInMigrationAdmin } from "./migration/initial-migration-auth.mjs";
import { readBackupKey } from "./migration/player-auth-migration-backup.mjs";
import { authActivationMessage } from "./operations/static-auth-activation-signature.mjs";
import { validBase, sameBase, requestVersionUpdate, assertReceipt, readVersionReceipt, reconcileVersionUpdate, verifyVersionUpdate } from "./static-code-cli.mjs";

const PATH = OP_PATHS.authActivation;
const CONFIRMATION = "ENABLE_VERIFIED_PLAYER_AUTH";
const UID = /^[a-zA-Z0-9_-]{1,128}$/;
const MODE_KEYS = ["writer-uid", "source-digest", "target-digest"];

function validMode(mode) {
  return !!mode && ["migration-pending", "active"].includes(mode.phase) && UID.test(mode["writer-uid"] ?? "")
    && Number.isSafeInteger(mode.revision) && mode.revision >= 1
    && ["catalog-digest", "source-digest", "target-digest"].every(key => typeof mode[key] === "string" && hasOperationDigest(mode[key]));
}

export async function inspectLiveAuthActivation(token, fetcher = fetch) {
  const value = await requestVersionUpdate(token, PATH, undefined, fetcher);
  if (value?.status !== "verified" || !validBase(value) || !validMode(value.mode)
    || typeof value["worker-enabled"] !== "boolean") throw new Error("実配信中の認証設定を確認できません。");
  return value;
}

/** 運用再開CLIは実配信中のWorkerを毎回照合し、ローカルの過去レポートを信用しません。 */
export async function assertLivePendingAuth(token, expectedMode, fetcher = fetch) {
  const value = await inspectLiveAuthActivation(token, fetcher);
  if (!value["worker-enabled"] || value.mode.phase !== "migration-pending"
    || value["expected-revision"] !== expectedMode.revision || value.mode.revision !== expectedMode.revision
    || value["catalog-digest"] !== expectedMode["catalog-digest"] || value.mode["catalog-digest"] !== expectedMode["catalog-digest"]
    || MODE_KEYS.some(key => value.mode[key] !== expectedMode[key])) throw new Error("Worker側の運用再開条件が一致しません。");
  return value;
}

function assertPlan(plan) {
  if (plan?.version !== 1 || plan.kind !== "auth-enable" || !validBase(plan)
    || !hasOperationUuid(plan["update-token"] ?? "") || !UID.test(plan["writer-uid"] ?? "")
    || !["source-digest", "target-digest"].every(key => typeof plan[key] === "string" && hasOperationDigest(plan[key]))) {
    throw new Error("認証有効化計画が不正です。");
  }
}

export async function planAuthActivation(token, fetcher = fetch) {
  const value = await inspectLiveAuthActivation(token, fetcher);
  if (value["worker-enabled"] || value.mode.phase !== "migration-pending"
    || value["expected-revision"] !== value.mode.revision || value["catalog-digest"] !== value.mode["catalog-digest"]) throw new Error("認証有効化の前提が一致しません。");
  return { version: 1, kind: "auth-enable", "expected-revision": value["expected-revision"], "expected-active": value["expected-active"],
    "catalog-digest": value["catalog-digest"], "update-token": randomUUID(),
    "writer-uid": value.mode["writer-uid"], "source-digest": value.mode["source-digest"], "target-digest": value.mode["target-digest"] };
}

export async function applyAuthActivation(token, plan, encodedKey, confirmation, fetcher = fetch) {
  assertPlan(plan);
  if (confirmation !== CONFIRMATION) throw new Error("認証有効化の確認文字列が必要です。");
  const key = readBackupKey(encodedKey);
  const value = await inspectLiveAuthActivation(token, fetcher);
  if (!sameBase(plan, value) || value["worker-enabled"] || value.mode.phase !== "migration-pending"
    || value.mode.revision !== plan["expected-revision"] || value.mode["catalog-digest"] !== plan["catalog-digest"]
    || MODE_KEYS.some(key => value.mode[key] !== plan[key])) throw new Error("認証有効化計画の基準が変更されています。");
  const input = Object.fromEntries(["expected-revision", "expected-active", "catalog-digest", "update-token", ...MODE_KEYS].map(key => [key, plan[key]]));
  input.signature = createHmac("sha256", key).update(authActivationMessage(input)).digest("hex");
  try {
    const result = await requestVersionUpdate(token, PATH, input, fetcher);
    assertReceipt(plan, result);
    return result;
  } catch { throw new Error("認証有効化の結果を確認できません。再送せず確定記録を照合してください。"); }
}

async function main() {
  const args = process.argv.slice(2);
  const [action, planPath, confirmation] = args;
  const valid = action === "status" && args.length === 1
    || ["plan", "receipt", "verify", "reconcile"].includes(action) && args.length === 2 && !!planPath
    || action === "apply" && args.length === 3 && !!planPath && confirmation === CONFIRMATION;
  if (!valid) throw new Error("引数不正");
  const credentials = await readMigrationCredentials(process.stdin);
  const token = await signInMigrationAdmin(process.env.FIREBASE_WEB_API_KEY, credentials);
  let result;
  if (action === "status") result = await inspectLiveAuthActivation(token);
  else if (action === "plan") {
    result = await planAuthActivation(token);
    await writeFile(planPath, JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  } else {
    const plan = JSON.parse((await readFile(planPath, "utf8")).replace(/^\uFEFF/, ""));
    assertPlan(plan);
    if (action === "apply") result = await applyAuthActivation(token, plan, process.env.STATIC_CODE_UPDATE_KEY, confirmation);
    else if (action === "receipt") result = await readVersionReceipt(token, plan);
    else if (action === "reconcile") result = await reconcileVersionUpdate(token, plan);
    else {
      const receipt = await verifyVersionUpdate(token, plan);
      const checked = await assertLivePendingAuth(token, { revision: plan["expected-revision"], "catalog-digest": plan["catalog-digest"],
        "writer-uid": plan["writer-uid"], "source-digest": plan["source-digest"], "target-digest": plan["target-digest"] });
      if (!sameBase(checked, { "expected-revision": receipt.revision, "expected-active": receipt.active, "catalog-digest": receipt["catalog-digest"] })) {
        throw new Error("照合中に公開版が変更されました。");
      }
      result = { ...receipt, "worker-enabled": true, phase: checked.mode.phase };
    }
  }
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    console.error("認証機能の操作を確認できません。再送せずstatus/receipt/reconcileで照合してください。");
    console.error("status | plan|receipt|verify|reconcile <plan-json> | apply <plan-json> ENABLE_VERIFIED_PLAYER_AUTH");
    process.exitCode = 1;
  });
}
