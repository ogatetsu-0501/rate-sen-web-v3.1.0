import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runPlayerAuthMigrationApplyCli, USAGE } from "./migration/player-auth-migration-apply-command.mjs";

export {
  parseApplyArguments,
  assertMigrationWriter,
} from "./migration/player-auth-migration-apply-command.mjs";

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runPlayerAuthMigrationApplyCli().catch(() => {
    console.error("認証移行を完了できません。再実行や切替解除をせず、バックアップと現在の切替状態を確認してください。");
    console.error(USAGE);
    process.exitCode = 1;
  });
}
