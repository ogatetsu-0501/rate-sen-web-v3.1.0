import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { readBootstrapReport } from "../migration/bootstrap-worker-command.mjs";

test("退避レポートがなければ一度だけ読み取り、架空のパスを含まない固定案内を返す", async () => {
  const calls = [];
  const missing = Object.assign(new Error("synthetic-backup/report.json"), { code: "ENOENT" });
  await assert.rejects(readBootstrapReport("synthetic-backup", async (...args) => {
    calls.push(args);
    throw missing;
  }), { message: "退避レポートが見つかりません。退避先と prepare の完了を確認してください。" });
  assert.deepEqual(calls, [[join("synthetic-backup", "report.json"), "utf8"]]);
});

test("退避レポートのJSONをそのまま解釈し、構文エラーを置き換えない", async () => {
  const report = { revision: 2, "backup-digest": "synthetic" };
  assert.deepEqual(await readBootstrapReport("synthetic-backup", async () => JSON.stringify(report)), report);
  await assert.rejects(readBootstrapReport("synthetic-backup", async () => ""), SyntaxError);
});

test("退避レポート未検出以外の読み取り例外は同一のまま伝える", async () => {
  const other = Object.assign(new Error("synthetic"), { code: "EIO" });
  await assert.rejects(readBootstrapReport("synthetic-backup", async () => { throw other; }), error => error === other);
});

test("実際のverifyコマンドは壊れた退避レポートの断片を標準エラーに出さない", async () => {
  const { spawnSync } = await import("node:child_process");
  const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { fileURLToPath } = await import("node:url");
  const directory = await mkdtemp(join(tmpdir(), "bootstrap-report-"));
  try {
    const marker = "SYNTHETIC_PRIVATE_REPORT_MARKER";
    await writeFile(join(directory, "report.json"), marker);
    const cli = fileURLToPath(new URL("../bootstrap-worker-cli.mjs", import.meta.url));
    const result = spawnSync(process.execPath, [cli, "verify", directory, "2"], { encoding: "utf8", env: {} });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.doesNotMatch(result.stderr, new RegExp(marker));
    assert.equal(result.stderr.trim(), "退避レポートのJSON形式が不正です。退避先と prepare の完了を確認してください。");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
