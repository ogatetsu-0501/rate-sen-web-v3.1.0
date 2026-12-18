import { runCliMain } from "./operations/cli-runtime.mjs";
import { runStaticMigrationCli } from "./migration/static-migration-command.mjs";

export { planStaticMigration, applyStaticMigration } from "./migration/static-migration-command.mjs";

void runCliMain(import.meta.url, runStaticMigrationCli, () => {
  console.error("初回静的移行を確認できません。apply後の失敗は自動再送せず、現在の配信版と予約状態を照合してください。");
  process.exitCode = 1;
});
