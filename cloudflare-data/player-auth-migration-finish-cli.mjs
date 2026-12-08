import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parsePlayerAuthMigrationArgs, loadVerifiedStaticPlayers, loadMigrationAuthUsers,
  withMigrationFirebase, readMigrationSource } from "./player-auth-migration-cli.mjs";
import { decryptMigrationBackup, readBackupKey } from "./migration/player-auth-migration-backup.mjs";
import { assertMigrationWriter } from "./player-auth-migration-apply-cli.mjs";
import { assertFinishConfirmation, finishPlayerAuthMigration } from "./migration/player-auth-migration-finish.mjs";
import { assertLivePendingAuth } from "./static-auth-activation-cli.mjs";
import { readMigrationCredentials, signInMigrationAdmin } from "./migration/initial-migration-auth.mjs";

const USAGE = "Usage: node player-auth-migration-finish-cli.mjs <static-dir> <revision> <catalog-digest> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir> <backup-path> <backup-key-file> <verify|activate|rollback> <confirmation>";

export function parseFinishArguments(args) {
  if (args.length !== 10 || !args.every(Boolean)) throw new Error(USAGE);
  const options = parsePlayerAuthMigrationArgs(args.slice(0, 6));
  const [backupPath, backupKeyPath, action, confirmation] = args.slice(6);
  assertFinishConfirmation(action, confirmation);
  return { ...options, backupPath, backupKeyPath, action, confirmation };
}

async function main() {
  const options = parseFinishArguments(process.argv.slice(2));
  const staticPlayers = await loadVerifiedStaticPlayers(options);
  const backupKey = readBackupKey(await readFile(options.backupKeyPath, "utf8"));
  const backup = decryptMigrationBackup(await readFile(options.backupPath, "utf8"), backupKey);
  // activateだけはスーパー管理者の本人認証で稼働中Workerを直接確認します。
  const token = options.action === "activate"
    ? await signInMigrationAdmin(process.env.FIREBASE_WEB_API_KEY, await readMigrationCredentials(process.stdin)) : null;
  const report = await withMigrationFirebase(options, async (db, auth) =>
    finishPlayerAuthMigration(backup, { ...options, staticPlayers, catalogDigest: options.digest }, {
      read: () => db.runTransaction(tx => readMigrationSource(db, tx), { readOnly: true }),
      loadAuthUsers: players => loadMigrationAuthUsers(auth, players),
      assertWriter: uid => assertMigrationWriter(db, auth, uid),
      assertLivePending: mode => assertLivePendingAuth(token, mode),
      commit: prepare => db.runTransaction(async tx => {
        const current = await readMigrationSource(db, tx);
        if (options.action === "activate") {
          const writerAdmin = await tx.get(db.doc("control-users/" + backup.mode["writer-uid"]));
          if (writerAdmin.exists) throw new Error("専用アカウントに管理者権限があります。");
        }
        const changes = await prepare(current);
        for (const player of changes.players) tx.set(db.doc("players/" + player.id), player.data);
        const modeRef = db.doc("system-config/player-auth-mode");
        if (changes.mode) tx.set(modeRef, changes.mode);
        else {
          tx.delete(modeRef);
          tx.delete(db.doc("system-config/player-auth-registry"));
        }
      }),
    }));
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => {
    // 原本・鍵・トークン・外部SDKエラーは表示しません。
    console.error("移行後操作を完了できません。自動再実行せず、現在の切替状態を確認してください。");
    console.error(USAGE);
    process.exitCode = 1;
  });
}
