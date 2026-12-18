import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runPlayerAuthMigrationCli } from "./migration/player-auth-migration-command.mjs";

export {
  parsePlayerAuthMigrationArgs,
  loadVerifiedStaticPlayers,
  loadMigrationAuthUsers,
  snapshotRows,
  withMigrationFirebase,
  readMigrationSource,
} from "./migration/player-auth-migration-command.mjs";

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runPlayerAuthMigrationCli().catch(error => {
    // SDKの生エラーに資格情報や個人データが含まれる可能性があるため出力しません。
    console.error("認証移行のdry-runに失敗しました。設定・確定データ・認証整合性を確認してください。");
    // 原本や外部SDKのエラーに含まれる任意文字列は出力しません。
    // 引数不正時だけ固定の利用方法を返します。
    if (error instanceof Error && error.message.startsWith("Usage: node player-auth-migration-cli.mjs ")) {
      console.error("Usage: node player-auth-migration-cli.mjs <static-dir> <revision> <catalog-digest> <admin-keys-json> <service-account-json> <firebase-admin-installed-dir>");
    }
    process.exitCode = 1;
  });
}
