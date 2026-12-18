import { printCliJson, runCliMain } from "./operations/cli-runtime.mjs";
import { OPERATION_SUFFIXES as OP_PATHS } from "./operations/operation-paths.mjs";
import { hasOperationUuid, hasOperationDigest } from "./operations/operation-plan-values.mjs";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { readMigrationCredentials, signInMigrationAdmin } from "./migration/initial-migration-auth.mjs";
import { decryptMigrationBackup, readBackupKey } from "./migration/player-auth-migration-backup.mjs";
import { validateWriterCredentials, WRITER_CREDENTIAL_CONTEXT } from "./auth/player-auth-writer-credentials.mjs";
import { writerSecretUpdateMessage } from "./operations/static-writer-secret-signature.mjs";
import { validBase, sameBase, requestVersionUpdate, assertReceipt, readVersionReceipt, verifyVersionUpdate, reconcileVersionUpdate } from "./static-code-cli.mjs";

const CONFIRMATION = "INSTALL_VERIFIED_PLAYER_AUTH_SECRETS";
const USAGE = "plan|apply <plan-json> <encrypted-credentials> <encryption-key-file> [INSTALL_VERIFIED_PLAYER_AUTH_SECRETS] | receipt|verify|reconcile <plan-json>";

/** 照合用の表示に必要な項目だけを取り出し、計画の出力形式は変えません。 */
export function writerSecretCliOutput(action, result) {
  if (action === "plan") return result;
  return {
    status: result.status,
    revision: result.revision,
    active: { versionId: result.active.versionId, deploymentId: result.active.deploymentId },
    "catalog-digest": result["catalog-digest"],
    ...(action === "verify" ? { "file-count": result["file-count"] } : {}),
  };
}

/** 固定順の照合値だけを保存し、資格情報本体は計画JSONへ保存しません。 */
function credentialDigest(value) {
  validateWriterCredentials(value);
  return createHash("sha256").update(JSON.stringify([value.version, value.projectId, value.uid, value.email, value.password, value.apiKey])).digest("hex");
}

function assertPlan(plan) {
  if (plan?.version !== 1 || plan.kind !== "writer-secret" || !validBase(plan)
    || typeof plan["update-token"] !== "string" || !hasOperationUuid(plan["update-token"])
    || typeof plan["credential-digest"] !== "string" || !hasOperationDigest(plan["credential-digest"])) throw new Error("認証Secret更新計画が不正です。");
}

export async function planWriterSecretUpdate(token, credentials, fetcher = fetch) {
  const digest = credentialDigest(credentials);
  const base = await requestVersionUpdate(token, OP_PATHS.codeUpdateBase, undefined, fetcher);
  if (!validBase(base)) throw new Error("基準配信版の応答が不正です。");
  return { version: 1, kind: "writer-secret", "expected-revision": base["expected-revision"],
    "expected-active": base["expected-active"], "catalog-digest": base["catalog-digest"],
    "update-token": randomUUID(), "credential-digest": digest };
}

export async function applyWriterSecretUpdate(token, credentials, plan, encodedKey, confirmation, fetcher = fetch) {
  assertPlan(plan);
  if (confirmation !== CONFIRMATION || credentialDigest(credentials) !== plan["credential-digest"]) throw new Error("確認文字列または資格情報の照合値が不正です。");
  const key = readBackupKey(encodedKey);
  const base = await requestVersionUpdate(token, OP_PATHS.codeUpdateBase, undefined, fetcher);
  if (!sameBase(plan, base)) throw new Error("計画作成後に配信版が変更されています。");
  const input = { "expected-revision": plan["expected-revision"], "expected-active": plan["expected-active"],
    "catalog-digest": plan["catalog-digest"], "update-token": plan["update-token"], credentials };
  input.signature = createHmac("sha256", key).update(writerSecretUpdateMessage(input)).digest("hex");
  try {
    const result = await requestVersionUpdate(token, OP_PATHS.writerSecretUpdate, input, fetcher);
    assertReceipt(plan, result);
    return result;
  } catch { throw new Error("認証Secret更新結果を確認できません。再送せず確定記録を照合してください。"); }
}

async function main(argv) {
  const args = argv;
  const [action, planPath, credentialPath, keyPath, confirmation] = args;
  const usesCredentials = ["plan", "apply"].includes(action);
  const valid = args.every(Boolean) && (action === "plan" && args.length === 4
    || action === "apply" && args.length === 5 && confirmation === CONFIRMATION
    || ["receipt", "verify", "reconcile"].includes(action) && args.length === 2);
  if (!valid) throw new Error(USAGE);
  const credentials = usesCredentials ? decryptMigrationBackup(await readFile(credentialPath, "utf8"),
    readBackupKey(await readFile(keyPath, "utf8")), WRITER_CREDENTIAL_CONTEXT) : null;
  if (credentials) validateWriterCredentials(credentials);
  const plan = action === "plan" ? null : JSON.parse((await readFile(planPath, "utf8")).replace(/^\uFEFF/, ""));
  if (plan) assertPlan(plan);
  const admin = await readMigrationCredentials(process.stdin);
  const token = await signInMigrationAdmin(process.env.FIREBASE_WEB_API_KEY, admin);
  let result;
  if (action === "plan") {
    result = await planWriterSecretUpdate(token, credentials);
    await writeFile(planPath, JSON.stringify(result, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  } else if (action === "apply") result = await applyWriterSecretUpdate(token, credentials, plan, process.env.STATIC_CODE_UPDATE_KEY, confirmation);
  else if (action === "receipt") result = await readVersionReceipt(token, plan);
  else if (action === "verify") result = await verifyVersionUpdate(token, plan);
  else result = await reconcileVersionUpdate(token, plan);
  printCliJson(writerSecretCliOutput(action, result));
}

void runCliMain(import.meta.url, main, () => {
  console.error("認証Secret操作を完了できません。配信結果が不明な場合は再送せずreceipt/reconcileで照合してください。");
  console.error(USAGE);
  process.exitCode = 1;
});
