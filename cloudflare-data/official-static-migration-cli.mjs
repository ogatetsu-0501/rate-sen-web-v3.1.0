import { printCliJson, runCliMain } from "./operations/cli-runtime.mjs";
import { runOfficialStaticMigrationCli, safeMigrationDiagnostic, USAGE } from "./migration/official-static-migration-command.mjs";

export {
  buildOfficialAssets,
  decodeSdkPlayer,
  downloadOfficialPublic,
  runMigrationStage,
  safeMigrationDiagnostic,
} from "./migration/official-static-migration-command.mjs";

// 既存の運用端末から呼ぶ入口はそのまま。通常Workerからは依存しない。
void runCliMain(import.meta.url, runOfficialStaticMigrationCli, error => {
  // SDKの詳細や原本、鍵を出力しない。失敗段階は既知の検証エラーのみ表示する。
  console.error("正式Firebase版の移行準備に失敗しました。クラウド上の原本は変更していません。");
  printCliJson(safeMigrationDiagnostic(error), console.error);
  if (error?.message === USAGE) console.error(USAGE);
  process.exitCode = 1;
});
