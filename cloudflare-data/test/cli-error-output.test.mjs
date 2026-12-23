import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cliRoot = new URL("../", import.meta.url);
const fixedPreflight = "切替前点検に失敗しました。Cloudflareの読み取り権限・公開URL・対象アカウントを確認してください。";

// 実CLIの入口を通す。親の環境と標準入力は渡さず、通信は子プロセス内の合成応答に限定。
function diagnostic(name, args, mode = "unused") {
  const setup = `
    let calls = 0;
    globalThis.fetch = async (_url, options) => {
      calls++;
      if (options.method !== "GET") process.exit(4);
      if (process.env.MODE === "conflict") return new Response("synthetic-response", { status: 409 });
      throw new Error("synthetic-dependency");
    };
    process.on("exit", () => {
      if (calls !== (process.env.MODE === "unused" ? 0 : 1)) process.exitCode = 3;
    });
  `;
  const entry = fileURLToPath(new URL(name, cliRoot));
  const env = mode === "unused" ? {} : { CLOUDFLARE_ACCOUNT_ID: "a".repeat(32), CLOUDFLARE_API_TOKEN: "synthetic-token" };
  const result = spawnSync(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(setup), entry, ...args], {
    env: { ...env, MODE: mode }, encoding: "utf8", input: "", timeout: 10000,
  });
  assert.equal(result.status, 1, name);
  assert.equal(result.stdout, "", name);
  assert.match(result.stderr, /[ぁ-んァ-ン一-龯]/u, name);
  assert.doesNotMatch(result.stderr, /synthetic-|\bat file:|\bat async /u, name);
  return result.stderr.trim();
}

test("全運用CLIで余分な引数の内容にかかわらず同じ案内だけを標準エラーへ出す", () => {
  const entries = readdirSync(cliRoot).filter(name => name.endsWith("-cli.mjs")).sort();
  // 未確認の新規CLIを自動実行せず、引数検証と副作用の有無を確認してから一覧に加える。
  assert.deepEqual(entries, [
    "bootstrap-worker-cli.mjs",
    "cutover-preflight-cli.mjs",
    "initial-migration-cli.mjs",
    "initial-staged-backup-cli.mjs",
    "official-bootstrap-cli.mjs",
    "official-resync-cli.mjs",
    "official-static-migration-cli.mjs",
    "player-auth-migration-apply-cli.mjs",
    "player-auth-migration-cli.mjs",
    "player-auth-migration-finish-cli.mjs",
    "player-auth-writer-provision-cli.mjs",
    "static-auth-activation-cli.mjs",
    "static-backup-cli.mjs",
    "static-code-cli.mjs",
    "static-migration-cli.mjs",
    "static-r2-retirement-cli.mjs",
    "static-writer-secret-cli.mjs",
  ]);
  for (const name of entries) {
    const first = diagnostic(name, Array(12).fill("synthetic-first"));
    const second = diagnostic(name, Array(12).fill("synthetic-second"));
    assert.equal(first, second, name);
  }
});

test("切替前点検はHTTP競合でも未知の通信失敗でも固定案内だけを出し、再試行しない", () => {
  for (const mode of ["conflict", "exception"]) {
    assert.equal(diagnostic("cutover-preflight-cli.mjs", [], mode), fixedPreflight);
  }
});
