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
