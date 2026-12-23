import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

function reportBuildError(code, message) {
  // 診断には固定文言のみを使い、パス・環境変数・生の例外を記録しません。
  console.error(JSON.stringify({ stage: "build-worker", code, message }));
}

const WRANGLER_VERSION = "4.168.0";
const [outputDirectory] = process.argv.slice(2);
const npmCli = process.env.npm_execpath;

// 出力先だけを受け取り、Wranglerへの任意オプションの転送は行いません。
const hasValidArguments = process.argv.length === 3 && !!outputDirectory
  && !outputDirectory.startsWith("-");
if (!hasValidArguments || !npmCli) {
  reportBuildError("invalid-invocation", "使用方法: npm run build:worker -- <新規出力先>");
  process.exitCode = 1;
} else {
  const output = resolve(outputDirectory);
  if (existsSync(output)) {
    reportBuildError("output-exists", "既存ファイルを上書きしないよう、新しい出力先を指定してください。");
    process.exitCode = 1;
  } else {
    // ローカルバンドルの生成専用。シェルを介さず、--dry-runを必ず指定します。
    const root = fileURLToPath(new URL("../", import.meta.url));
    const args = [
      npmCli, "exec", "--yes", "--package=wrangler@" + WRANGLER_VERSION, "--",
      "wrangler", "deploy", "--config", "cloudflare-data/wrangler.static.jsonc",
      "--dry-run", "--outdir", output,
    ];
    // ビルドには本番のCloudflare資格情報を渡しません。
    const environment = { ...process.env };
    for (const key of Object.keys(environment)) {
      const normalizedKey = key.toUpperCase();
      const isCloudflareCredential = /^(?:CLOUDFLARE_|CF_)(?:API_TOKEN|API_KEY|EMAIL|ACCOUNT_ID|GLOBAL_API_KEY)$/.test(normalizedKey);
      if (isCloudflareCredential) delete environment[key];
    }
    const result = spawnSync(process.execPath, args, {
      cwd: root, env: environment, stdio: "inherit",
    });
    if (result.error || result.status !== 0) {
      reportBuildError("build-failed", "Workerバンドルを生成できませんでした。");
    }
    process.exitCode = result.status ?? 1;
  }
}
