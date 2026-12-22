import assert from "node:assert/strict";
import test from "node:test";
import { initialMigrationDiagnostic, parseMigrationArguments, readInitialMigrationInputs } from "../migration/initial-migration-command.mjs";

const options = { historyPath: "synthetic-first", keyPath: "synthetic-second" };

for (const [missing, message] of [
  [options.historyPath, "移行履歴JSONが見つかりません。history-json の指定を確認してください。"],
  [options.keyPath, "移行用鍵JSONが見つかりません。key-json の指定を確認してください。"],
]) {
  test(missing + " の未検出時は引数名だけを案内する", async () => {
    const calls = [];
    await assert.rejects(readInitialMigrationInputs(options, async path => {
      calls.push(path);
      if (path === missing) throw Object.assign(new Error(path), { code: "ENOENT" });
      return {};
    }), { message });
    assert.deepEqual(calls, [options.historyPath, options.keyPath]);
  });
}

test("両入力を順に一度ずつ並行で読み、完了順にかかわらず元の値を引数順で返す", async () => {
  const calls = [];
  const first = { index: 1 };
  const second = { index: 2 };
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const result = readInitialMigrationInputs(options, path => {
    calls.push(path);
    return path === options.historyPath ? pending : Promise.resolve(second);
  });
  assert.deepEqual(calls, [options.historyPath, options.keyPath]);
  finish(first);
  const values = await result;
  assert.equal(values[0], first);
  assert.equal(values[1], second);
});

test("JSON構文エラーと未検出以外の読込例外は同一のまま返す", async () => {
  for (const other of [new SyntaxError("synthetic"), Object.assign(new Error("synthetic"), { code: "EIO" })]) {
    await assert.rejects(readInitialMigrationInputs(options, async path => {
      if (path === options.keyPath) throw other;
      return {};
    }), error => error === other);
  }
});

test("CLIの診断は入力断片とローカルパスを表示しない", async () => {
  for (const error of [
    new SyntaxError("synthetic-json-fragment"),
    Object.assign(new Error("synthetic-private-path"), { code: "EIO" }),
  ]) {
    const caught = await readInitialMigrationInputs(options, async () => { throw error; }).catch(result => result);
    const diagnostic = initialMigrationDiagnostic(caught);
    assert.doesNotMatch(diagnostic, /synthetic-/);
    assert.match(diagnostic, error instanceof SyntaxError ? /入力JSONの形式/ : /再送せず/);
  }
  assert.throws(() => parseMigrationArguments([]), error => initialMigrationDiagnostic(error) === error.message);
  const missing = await readInitialMigrationInputs(options, async () => {
    throw Object.assign(new Error("synthetic-private-path"), { code: "ENOENT" });
  }).catch(result => result);
  assert.match(initialMigrationDiagnostic(missing), /history-json/);
});
