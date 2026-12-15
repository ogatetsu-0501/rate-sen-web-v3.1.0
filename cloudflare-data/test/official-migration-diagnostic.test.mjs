import test from "node:test";
import assert from "node:assert/strict";
import { printCliJson } from "../operations/cli-runtime.mjs";
import { runMigrationStage, safeMigrationDiagnostic } from "../official-static-migration-cli.mjs";

test("移行の内側の失敗工程を保持し、外部の任意メッセージは出力しない", async () => {
  const original = Object.assign(new Error("private-key: SECRET"), { code: 7 });
  await assert.rejects(() => runMigrationStage("firebase-sdk-init", () => runMigrationStage("firestore-read", () => { throw original; })), error => {
    const diagnostic = safeMigrationDiagnostic(error);
    assert.deepEqual(diagnostic, { stage: "firestore-read", reason: "未分類のエラー。工程を確認してください。", code: 7 });
    assert.ok(!JSON.stringify(diagnostic).includes("SECRET"));
    return true;
  });
});

test("既知エラーの追加情報も出力せず、固定理由だけを返す", async () => {
  await assert.rejects(() => runMigrationStage("firestore-read", () => {
    throw new Error("ログイン設定に旧形式または有効状態の欠損があります。 PRIVATE");
  }), error => {
    assert.deepEqual(safeMigrationDiagnostic(error), { stage: "firestore-read", reason: "旧ログイン設定または有効状態の欠損があります。" });
    return true;
  });
});

test("R2の診断はHTTP状態・安全な通信コード・例外分類だけを公開する", async () => {
  const error = Object.assign(new Error("詳細対戦アーカイブの通信に失敗しました。 PRIVATE", {
    cause: new TypeError("SECRET", { cause: Object.assign(new Error("private hostname"), { code: "ENOTFOUND" }) }),
  }), { archiveOperation: "get" });
  await assert.rejects(() => runMigrationStage("battle-archive-read/r2-v1", () => { throw error; }), caught => {
    assert.deepEqual(safeMigrationDiagnostic(caught), {
      stage: "battle-archive-read/r2-v1", reason: "詳細対戦R2への通信に失敗しました。",
      operation: "get", "network-code": "ENOTFOUND", "error-type": "TypeError",
    });
    return true;
  });
});

test("工程開始前のファイル読込失敗は既定の分類と既知のコードだけを記録する", () => {
  const expected = { stage: "arguments-or-download", reason: "未分類のエラー。工程を確認してください。" };
  const path = "/synthetic/example/input.json";
  for (const code of ["ENOENT", "UNKNOWN_FIXTURE_CODE"]) {
    const error = Object.assign(new Error(`合成ファイルを読み込めません: ${path}`), { code, path });
    const diagnostic = JSON.parse(JSON.stringify(safeMigrationDiagnostic(error)));
    assert.deepEqual(diagnostic, code === "ENOENT" ? { ...expected, code } : expected);
  }
});


test("診断先を指定しても安全な移行診断だけを既存の2スペースJSONで出力する", () => {
  const output = [];
  const error = new Error("fixture: source file could not be read");
  printCliJson(safeMigrationDiagnostic(error), value => output.push(value));
  assert.deepEqual(output, [
    '{\n  "stage": "arguments-or-download",\n  "reason": "未分類のエラー。工程を確認してください。"\n}',
  ]);
});
