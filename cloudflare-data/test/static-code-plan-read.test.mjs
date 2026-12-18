import assert from "node:assert/strict";
import test from "node:test";
import { readCodePlan } from "../static-code-cli.mjs";

test("計画JSONはUTF-8で一度読み、BOMの有無で値を変えない", async () => {
  for (const bom of ["", "\uFEFF"]) {
    const calls = [];
    assert.deepEqual(await readCodePlan("synthetic-plan", async (...args) => {
      calls.push(args);
      return bom + '{"revision":2}';
    }), { revision: 2 });
    assert.deepEqual(calls, [["synthetic-plan", "utf8"]]);
  }
});

test("計画JSONの未検出時だけ固定案内を返す", async () => {
  await assert.rejects(readCodePlan("synthetic-plan", async () => {
    throw Object.assign(new Error("synthetic-plan"), { code: "ENOENT" });
  }), { message: "コード更新計画JSONが見つかりません。指定した計画JSONの場所を確認してください。" });
});

test("別の読込例外は同一で、構文エラーも保持する", async () => {
  const other = Object.assign(new Error("synthetic"), { code: "EIO" });
  await assert.rejects(readCodePlan("synthetic-plan", async () => { throw other; }), error => error === other);
  await assert.rejects(readCodePlan("synthetic-plan", async () => ""), SyntaxError);
});
