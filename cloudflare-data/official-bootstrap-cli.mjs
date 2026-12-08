import { runCliMain } from "./operations/cli-runtime.mjs";
import { runOfficialBootstrapCli } from "./migration/official-bootstrap-command.mjs";

export { inspectOfficialDeployment, applyOfficialRegistration, verifyOfficialRegistration, diagnoseOfficialDeployment } from "./migration/official-bootstrap-command.mjs";

void runCliMain(import.meta.url, runOfficialBootstrapCli, () => {
  console.error("初回登録の確認に失敗しました。applyの結果が不明な場合は再送せずverifyを実行してください。");
  process.exitCode = 1;
});
