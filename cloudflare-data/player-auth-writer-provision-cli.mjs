import { readFile, realpath } from "node:fs/promises";
import { dirname, relative, resolve, isAbsolute, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readBackupKey, saveMigrationBackup, decryptMigrationBackup } from "./migration/player-auth-migration-backup.mjs";
import { withMigrationFirebase } from "./player-auth-migration-cli.mjs";
import { createWriterCredentials, provisionWriter, WRITER_CREDENTIAL_CONTEXT, validateWriterCredentials } from "./auth/player-auth-writer-provision.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "prepare <api-key-file> <encrypted-credentials> <encryption-key-file> PREPARE_PLAYER_AUTH_WRITER | provision|verify <service-account-json> <firebase-admin-installed-dir> <encrypted-credentials> <encryption-key-file> PROVISION_PLAYER_AUTH_WRITER|VERIFY_PLAYER_AUTH_WRITER";

export function parseWriterProvisionArguments(args) {
  const [action, ...values] = args;
  const confirmation = { prepare: "PREPARE_PLAYER_AUTH_WRITER", provision: "PROVISION_PLAYER_AUTH_WRITER",
    verify: "VERIFY_PLAYER_AUTH_WRITER" };
  const valid = Object.hasOwn(confirmation, action) && args.every(Boolean)
    && values.length === (action === "prepare" ? 4 : 5) && values.at(-1) === confirmation[action];
  if (!valid) throw new Error(USAGE);
  if (action === "prepare") {
    const [apiKeyPath, credentialPath, keyPath] = values;
    return { action, apiKeyPath, credentialPath, keyPath };
  }
  const [serviceAccountPath, sdkDir, credentialPath, keyPath] = values;
  return { action, serviceAccountPath, sdkDir, credentialPath, keyPath };
}

/** 保存先をGit作業ツリー外の既存ディレクトリに限定します。 */
async function assertPrivatePath(path, isNew = false) {
  const root = await realpath(ROOT);
  const target = isNew ? resolve(await realpath(dirname(resolve(path))), resolve(path).split(sep).at(-1)) : await realpath(path);
  const rel = relative(root, target);
  const isInside = !rel || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep));
  if (isInside) throw new Error("資格情報はGit作業ツリー外に保存してください。");
  return target;
}

/** 専用UIDは一般選手・管理者に紐付けず、稼働中アカウントへの再発行を禁止します。 */
async function assertIsolated(db, uid, action) {
  await db.runTransaction(async tx => {
    const [mode, admin, account, links] = await Promise.all([
      tx.get(db.doc("system-config/player-auth-mode")),
      tx.get(db.doc("control-users/" + uid)),
      tx.get(db.doc("accounts/" + uid)),
      tx.get(db.collection("players").where("firebase-uid", "==", uid).limit(1)),
    ]);
    const current = mode.data();
    const allowedMode = !mode.exists || (current?.["writer-uid"] === uid
      && (current.phase === "migration-pending" || (action === "verify" && current.phase === "active")));
    if (!allowedMode || admin.exists || account.exists || !links.empty) throw new Error("専用UIDの利用条件が不正です。");
  }, { readOnly: true });
}

async function main() {
  const options = parseWriterProvisionArguments(process.argv.slice(2));
  const keyPath = await assertPrivatePath(options.keyPath);
  const key = readBackupKey(await readFile(keyPath, "utf8"));
  const credentialPath = await assertPrivatePath(options.credentialPath, options.action === "prepare");
  if (options.action === "prepare") {
    const apiKey = (await readFile(await assertPrivatePath(options.apiKeyPath), "utf8")).trim();
    const credentials = createWriterCredentials(apiKey);
    await saveMigrationBackup(credentialPath, key, credentials, WRITER_CREDENTIAL_CONTEXT);
    // UIDのみ移行用に表示。資格情報やトークンは表示しません。
    console.log(JSON.stringify({ status: "prepared", project: credentials.projectId, "writer-uid": credentials.uid }, null, 2));
    return;
  }
  const credentials = decryptMigrationBackup(await readFile(credentialPath, "utf8"), key, WRITER_CREDENTIAL_CONTEXT);
  validateWriterCredentials(credentials);
  options.serviceAccountPath = await assertPrivatePath(options.serviceAccountPath);
  const result = await withMigrationFirebase(options, (db, auth) =>
    provisionWriter(credentials, { auth, assertIsolated: (uid, action) => assertIsolated(db, uid, action) }, options.action));
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    // SDKの任意エラー・APIキー・パスワード・トークンはログに出さない。
    console.error("専用認証アカウントの準備・照合に失敗しました。既存アカウントの削除やパスワード変更を行わず、同じ暗号化資格情報を確認してください。");
    console.error(USAGE);
    process.exitCode = 1;
  });
}
