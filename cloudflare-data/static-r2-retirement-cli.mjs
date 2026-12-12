import { runCliMain } from "./operations/cli-runtime.mjs";
import { runStaticR2RetirementCli } from "./migration/static-r2-retirement-command.mjs";

export {
  readR2RetirementStatus, planR2Retirement, applyR2Retirement, verifyR2Retirement,
} from "./migration/static-r2-retirement-command.mjs";

void runCliMain(import.meta.url, runStaticR2RetirementCli, () => {
  console.error("R2切離し操作を確認できません。再送せずstatus/receipt/reconcileで照合してください。");
  console.error("status | plan <plan-json> <static-entry-bundle> | apply <plan-json> <static-entry-bundle> RETIRE_VERIFIED_R2_BINDINGS | receipt|verify|reconcile <plan-json>");
  process.exitCode = 1;
});
