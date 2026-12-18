import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runPlayerAuthMigrationFinishCli, USAGE } from "./migration/player-auth-migration-finish-command.mjs";

export {
  parseFinishArguments,
} from "./migration/player-auth-migration-finish-command.mjs";

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runPlayerAuthMigrationFinishCli().catch(() => {
    // 原本・鍵・トークン・外部SDKエラーは表示しません。
    console.error("移行後操作を完了できません。自動再実行せず、現在の切替状態を確認してください。");
    console.error(USAGE);
    process.exitCode = 1;
  });
}
