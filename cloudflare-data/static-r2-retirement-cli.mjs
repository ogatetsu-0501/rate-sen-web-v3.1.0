import { OPERATION_SUFFIXES as OP_PATHS } from "./operations/operation-paths.mjs";
import { hasOperationDigest } from "./operations/operation-plan-values.mjs";
import { printCliJson, runCliMain } from "./operations/cli-runtime.mjs";
import { readFile, writeFile } from "node:fs/promises";
import { readMigrationCredentials, signInMigrationAdmin } from "./migration/initial-migration-auth.mjs";
import { planCodeUpdate, applySignedCodeUpdate, validBase, sameBase, readVersionReceipt,
  verifyVersionUpdate, reconcileVersionUpdate, loadBundle, requestVersionUpdate } from "./static-code-cli.mjs";
import { r2RetirementMessage } from "./operations/static-r2-retirement-signature.mjs";

const PATH = OP_PATHS.r2Retirement;
const CONFIRM = "RETIRE_VERIFIED_R2_BINDINGS";
const EXPECTED = ["BATTLE_ANALYSIS_R2", "TOURNAMENT_R2"];

/** 返されたバインディングは既知の2項目か空配列だけを許可します。 */
export async function readR2RetirementStatus(token, fetcher = fetch) {
  const value = await requestVersionUpdate(token, PATH, undefined, fetcher);
  const bindings = value["r2-bindings"];
  const valid = value.status === "verified" && validBase(value)
    && hasOperationDigest(value["code-digest"] ?? "") && Array.isArray(bindings)
    && (bindings.length === 0 || JSON.stringify(bindings) === JSON.stringify(EXPECTED));
  if (!valid) throw new Error("R2切離し状態が不正です。");
  return value;
}

function assertPlan(plan) {
  const valid = plan?.kind === "r2-retirement" && plan.version === 1 && validBase(plan)
    && /^[a-f0-9-]{36}$/i.test(plan["update-token"] ?? "")
    && hasOperationDigest(plan["code-digest"] ?? "") && Number.isSafeInteger(plan["code-size"]) && plan["code-size"] > 0;
  if (!valid) throw new Error("R2切離し計画が不正です。");
}

export async function planR2Retirement(token, bundle, fetcher = fetch) {
  const status = await readR2RetirementStatus(token, fetcher);
  const plan = await planCodeUpdate(token, bundle, fetcher);
  if (!sameBase(status, plan) || status["r2-bindings"].length !== 2) throw new Error("R2切離しの基準版が一致しません。");
  return { ...plan, kind: "r2-retirement" };
}

export async function applyR2Retirement(token, bundle, plan, key, confirmation, fetcher = fetch) {
  assertPlan(plan);
  if (confirmation !== CONFIRM) throw new Error("R2切離しの確認文字列が必要です。");
  const status = await readR2RetirementStatus(token, fetcher);
  if (!sameBase(status, plan) || status["r2-bindings"].length !== 2) throw new Error("R2切離しの基準版が一致しません。");
  return applySignedCodeUpdate(token, bundle, plan, key, confirmation, CONFIRM, PATH, r2RetirementMessage, fetcher);
}

export async function verifyR2Retirement(token, plan, fetcher = fetch) {
  assertPlan(plan);
  const receipt = await verifyVersionUpdate(token, plan, fetcher);
  const status = await readR2RetirementStatus(token, fetcher);
  const base = { "expected-revision": receipt.revision, "expected-active": receipt.active, "catalog-digest": receipt["catalog-digest"] };
  if (!sameBase(status, base) || status["r2-bindings"].length || status["code-digest"] !== plan["code-digest"]) {
    throw new Error("R2切離し後のコードまたはバインディングが一致しません。");
  }
  return { ...receipt, "r2-bindings": [], "code-digest": status["code-digest"] };
}

async function main(argv) {
  const args = argv;
  const [action, planPath, bundlePath, confirmation] = args;
  const valid = action === "status" && args.length === 1
    || action === "plan" && args.length === 3 && args.every(Boolean)
    || action === "apply" && args.length === 4 && args.every(Boolean) && confirmation === CONFIRM
    || ["receipt", "verify", "reconcile"].includes(action) && args.length === 2 && !!planPath;
  if (!valid) throw new Error("引数不正");
  const credentials = await readMigrationCredentials(process.stdin);
  const token = await signInMigrationAdmin(process.env.FIREBASE_WEB_API_KEY, credentials);
  let result;
  if (action === "status") result = await readR2RetirementStatus(token);
  else if (action === "plan") {
    result = await planR2Retirement(token, await loadBundle(bundlePath));
    await writeFile(planPath, JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  } else {
    const plan = JSON.parse((await readFile(planPath, "utf8")).replace(/^\uFEFF/, ""));
    assertPlan(plan);
    if (action === "apply") result = await applyR2Retirement(token, await loadBundle(bundlePath), plan, process.env.STATIC_CODE_UPDATE_KEY, confirmation);
    else if (action === "receipt") result = await readVersionReceipt(token, plan);
    else if (action === "reconcile") result = await reconcileVersionUpdate(token, plan);
    else result = await verifyR2Retirement(token, plan);
  }
  printCliJson(result);
}

void runCliMain(import.meta.url, main, () => {
  console.error("R2切離し操作を確認できません。再送せずstatus/receipt/reconcileで照合してください。");
  console.error("status | plan <plan-json> <static-entry-bundle> | apply <plan-json> <static-entry-bundle> RETIRE_VERIFIED_R2_BINDINGS | receipt|verify|reconcile <plan-json>");
  process.exitCode = 1;
});
