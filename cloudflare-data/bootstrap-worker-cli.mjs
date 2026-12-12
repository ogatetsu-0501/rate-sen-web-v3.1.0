import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runBootstrapWorkerCli } from "./migration/bootstrap-worker-command.mjs";

export { writeBootstrapBackup, assertBootstrapBackup } from "./migration/bootstrap-worker-command.mjs";

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { await runBootstrapWorkerCli(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
