import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { initialMigrationDiagnostic, runInitialMigrationCli } from "./migration/initial-migration-command.mjs";

export { parseMigrationArguments } from "./migration/initial-migration-command.mjs";

// テストから読み込むだけではFirestoreに接続しません。
const isMain = !!process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  runInitialMigrationCli().catch(error => {
    console.error("移行検証停止:", initialMigrationDiagnostic(error));
    process.exitCode = 1;
  });
}
