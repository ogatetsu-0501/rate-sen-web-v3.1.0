import assert from "node:assert/strict";
import test from "node:test";
import { planCodeUpdate, readCodePlan, staticCodeErrorDiagnostic } from "../static-code-cli.mjs";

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

test("CLIの診断は予定した診断だけを表示し、予期しない内容は表示しない", async () => {
  const missing = await readCodePlan("plan.json", async () => {
    throw Object.assign(new Error("synthetic-local-path"), { code: "ENOENT" });
  }).catch((error) => error);
  assert.equal(staticCodeErrorDiagnostic(missing), missing.message);
  for (const error of [new SyntaxError("synthetic-plan-fragment"), new Error("synthetic-local-path"), null]) {
    const result = staticCodeErrorDiagnostic(error);
    assert.match(result, /再送せずreceipt\/verify\/reconcile/);
    assert.doesNotMatch(result, /synthetic-/);
  }
});


test("既知の操作エラーは診断を残すが、応答本文は表示しない", async () => {
  const error = await planCodeUpdate("fixture", Buffer.from("export {};"), async () => (
    new Response("synthetic-password-in-body", { status: 503 })
  )).catch(value => value);
  assert.equal(staticCodeErrorDiagnostic(error), "コード更新APIに失敗しました (HTTP 503)。");
});
