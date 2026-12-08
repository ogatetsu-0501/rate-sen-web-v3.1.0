import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parsePlayerAuthMigrationArgs, loadVerifiedStaticPlayers, loadMigrationAuthUsers,
  withMigrationFirebase, readMigrationSource } from "./player-auth-migration-cli.mjs";
import { saveMigrationBackup, readBackupKey } from "./migration/player-auth-migration-backup.mjs";
import { applyPlayerAuthMigration, MIGRATION_CONFIRMATION } from "./migration/player-auth-migration-apply.mjs";

const USAGE = "Usage: node player-auth-migration-apply-cli.mjs <static-dir> <revision> <catalog-digest> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir> <source-digest> <target-digest> <writer-uid> <backup-path> <backup-key-file> REPLACE_VERIFIED_PLAYER_AUTH_RECORDS";

/** 読み取りCLIとは分離し、確認文字列・照合値・保存先を必須にします。 */
export function parseApplyArguments(args) {
  if (args.length !== 12 || !args.every(Boolean) || args[11] !== MIGRATION_CONFIRMATION) throw new Error(USAGE);
  const base = parsePlayerAuthMigrationArgs(args.slice(0, 6));
  const [sourceDigest, targetDigest, writerUid, backupPath, backupKeyPath, confirmation] = args.slice(6);
  if (![sourceDigest, targetDigest].every(value => /^[a-f0-9]{64}$/.test(value))
    || !/^[a-zA-Z0-9_-]{1,128}$/.test(writerUid)) throw new Error(USAGE);
  return { ...base, sourceDigest, targetDigest, writerUid, backupPath, backupKeyPath, confirmation };
}

/** 移行・再開時に同じ専用アカウント条件を使用します。 */
export async function assertMigrationWriter(db, auth, uid) {
  const writer = await auth.getUser(uid);
  const isWriter = !writer.disabled && typeof writer.email === "string"
    && /^[a-z0-9._-]+@beyrate-worker\.invalid$/.test(writer.email)
    && writer.customClaims?.["player-auth-writer"] === true;
  if (!isWriter || (await db.doc("control-users/" + uid).get()).exists
    || (await db.doc("accounts/" + uid).get()).exists) throw new Error("専用アカウント設定が不正です。");
}

async function main() {
  const options = parseApplyArguments(process.argv.slice(2));
  const staticPlayers = await loadVerifiedStaticPlayers(options);
  const backupKey = readBackupKey(await readFile(options.backupKeyPath, "utf8"));
  const adminKeys = JSON.parse((await readFile(options.adminKeysPath, "utf8")).replace(/^\uFEFF/, ""));
  if (Object.values(adminKeys.keys).some(key => Buffer.from(key, "base64").equals(backupKey))) {
    throw new Error("管理専用鍵とバックアップ専用鍵を分離してください。");
  }
  const report = await withMigrationFirebase(options, async (db, auth) => {
    // 専用アカウントの事前発行と権限限定を確認します。管理者アカウントは流用しません。
    await assertMigrationWriter(db, auth, options.writerUid);
    return applyPlayerAuthMigration({ ...options, staticPlayers, catalogDigest: options.digest }, {
      read: () => db.runTransaction(tx => readMigrationSource(db, tx), { readOnly: true }),
      loadAuthUsers: players => loadMigrationAuthUsers(auth, players),
      backup: original => saveMigrationBackup(options.backupPath, backupKey, original),
      commit: prepare => db.runTransaction(async tx => {
        const source = await readMigrationSource(db, tx);
        const writerAdmin = await tx.get(db.doc("control-users/" + options.writerUid));
        if (writerAdmin.exists) throw new Error("専用アカウントに管理者権限があります。");
        const { records, mode, registry } = await prepare(source);
        for (const record of records) tx.set(db.doc("players/" + record["management-id"]), record);
        tx.create(db.doc("system-config/player-auth-mode"), mode);
        tx.create(db.doc("system-config/player-auth-registry"), registry);
      }),
    });
  });
  // 確認完了後も切替中のまま停止します。運用再開は別工程です。
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    console.error("認証移行を完了できません。再実行や切替解除をせず、バックアップと現在の切替状態を確認してください。");
    console.error(USAGE);
    process.exitCode = 1;
  });
}
