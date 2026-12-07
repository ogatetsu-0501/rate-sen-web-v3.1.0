import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const buildScript = fileURLToPath(new URL("../build-worker.mjs", import.meta.url));
const rejectScript = fileURLToPath(new URL("../reject-direct-deploy.mjs", import.meta.url));

test("旧Hostingのnpmコマンドは配備せずエラー終了する", async () => {
  const pkg = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.scripts["deploy:hosting"], "node scripts/reject-direct-deploy.mjs");
  const result = spawnSync(process.execPath, [rejectScript], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /直接デプロイは禁止/);
});

test("Workerビルドは固定のdry-runだけを実行し、Cloudflare資格情報を渡さない", async () => {
  const directory = await mkdtemp(join(tmpdir(), "beyrate-worker-build-"));
  try {
    // 実際のnpmやWranglerを実行せず、子プロセスの引数と環境だけを確認します。
    const npmCli = join(directory, "mock-npm.mjs");
    await writeFile(npmCli, `console.log(JSON.stringify({
      args: process.argv.slice(2),
      hasToken: Object.hasOwn(process.env, "CLOUDFLARE_API_TOKEN"),
      hasKey: Object.hasOwn(process.env, "CF_API_KEY")
    }));`);
    const output = join(directory, "bundle");
    const env = { ...process.env, npm_execpath: npmCli, CLOUDFLARE_API_TOKEN: "dummy", CF_API_KEY: "dummy" };
    const result = spawnSync(process.execPath, [buildScript, output], { encoding: "utf8", env });
    assert.equal(result.status, 0, result.stderr);
    const call = JSON.parse(result.stdout);
    assert.deepEqual(call.args, [
      "exec", "--yes", "--package=wrangler@4.168.0", "--", "wrangler",
      "deploy", "--config", "cloudflare-data/wrangler.static.jsonc", "--dry-run", "--outdir", output,
    ]);
    assert.equal(call.hasToken, false);
    assert.equal(call.hasKey, false);

    // 配備オプションの追加や既存ディレクトリへの上書きを拒否します。
    for (const args of [[output, "--dry-run=false"], ["--dry-run=false"], [directory]]) {
      const rejected = spawnSync(process.execPath, [buildScript, ...args], { encoding: "utf8", env });
      assert.equal(rejected.status, 1);
      assert.equal(rejected.stdout, "");
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
