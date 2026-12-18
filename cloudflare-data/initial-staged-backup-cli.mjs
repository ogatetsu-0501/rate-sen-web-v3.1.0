import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runInitialStagedBackupCli } from "./migration/initial-staged-backup-command.mjs";

export { collectInitialStagedSource } from "./migration/initial-staged-backup-command.mjs";

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runInitialStagedBackupCli().catch(() => {
    // 原本や任意の外部応答をログへ出さず、失敗時は移行を中止します。
    console.error("初回候補の確認・退避に失敗しました。既存原本は変更していません。");
    process.exitCode = 1;
  });
}
