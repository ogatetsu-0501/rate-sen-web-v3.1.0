import assert from "node:assert/strict";
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { test } from "node:test";
import ts from "typescript";

const cwd = fileURLToPath(new URL("../../", import.meta.url));
const runnerPatterns = {
  unit: "**/test/**/*.test.{ts,tsx}",
  worker: "cloudflare-data/**/test/**/*.test.mjs",
  scripts: "scripts/test/**/*.test.mjs",
  rules: "tests/{firestore-rules.test.ts,firestore-player-auth-rest.test.mjs}",
};
const ignored = ["**/node_modules", "**/dist", "**/coverage", "**/.wrangler", "**/.git"];

const expectedRunner = new Map([
  ["apps", "unit"], ["packages", "unit"], ["cloudflare-data", "worker"],
  ["scripts", "scripts"], ["tests", "rules"],
]);

function testFiles(pattern, directory = cwd) {
  return globSync(pattern, { cwd: directory, exclude: ignored })
    .map(path => path.replaceAll("\\", "/"));
}

function registeredFiles(directory) {
  return Object.fromEntries(
    Object.entries(runnerPatterns).map(([runner, pattern]) => [runner, new Set(testFiles(pattern, directory))]),
  );
}

function layoutProblem(path, registered) {
  const root = path.split("/")[0];
  const expected = expectedRunner.get(root);
  const runners = Object.keys(registered).filter(runner => registered[runner].has(path));
  if (!expected || runners.length !== 1 || runners[0] !== expected) {
    return `期待するテストランナー: ${expected ?? "なし"}、検出: ${runners.join(", ") || "なし"}`;
  }
  return undefined;
}

function registeredCase(call) {
  let callee = call.expression;
  // it.each(cases)("title", fn) and test.each(cases)("title", fn).
  if (ts.isCallExpression(callee)) {
    callee = callee.expression;
    if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== "each") return false;
  }
  if (ts.isPropertyAccessExpression(callee)) {
    if (!["each", "skip", "todo", "only", "concurrent", "fails", "sequential"].includes(callee.name.text)) return false;
    callee = callee.expression;
  }
  return ts.isIdentifier(callee) && ["it", "test"].includes(callee.text);
}

function literalTitleProblems(path, text) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const scopes = new Map();
  const problems = [];
  // Generated titles are left to the runner; inspect literal names without executing the suites.
  function visit(node) {
    if (ts.isCallExpression(node) && registeredCase(node) && node.arguments.length > 0) {
      const [name] = node.arguments;
      if (ts.isStringLiteralLike(name)) {
        const title = name.text.trim();
        const line = source.getLineAndCharacterOfPosition(name.getStart(source)).line + 1;
        // Independent blocks/suites can legitimately cover the same expectation.
        let block = node.parent;
        while (block && !ts.isBlock(block) && !ts.isSourceFile(block)) block = block.parent;
        if (!scopes.has(block)) scopes.set(block, new Set());
        const names = scopes.get(block);
        if (!title) problems.push(`${path}:${line}: 空のテスト名`);
        else if (/^(?:test|it|works|テスト|確認|動作確認)[。.!]?$/.test(title.toLowerCase())) {
          problems.push(`${path}:${line}: 期待する結果がない仮のテスト名`);
        } else if (names.has(title)) problems.push(`${path}:${line}: 同じブロックに重複したテスト名: ${title}`);
        names.add(title);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return problems;
}

test("配置検査と実行コマンドで同じ検索パターンを使う", () => {
  function vitestIncludes(config) {
    const source = ts.createSourceFile(config, readFileSync(join(cwd, config), "utf8"), ts.ScriptTarget.Latest, true);
    const includes = [];
    function visit(node) {
      // このリポジトリの両設定では、テストの include はリテラル配列。
      if (ts.isPropertyAssignment(node) && node.name.getText(source) === "test"
          && ts.isObjectLiteralExpression(node.initializer)) {
        for (const field of node.initializer.properties) {
          if (ts.isPropertyAssignment(field) && field.name.getText(source) === "include"
              && ts.isArrayLiteralExpression(field.initializer)) {
            includes.push(...field.initializer.elements.map(element => {
              assert.ok(ts.isStringLiteralLike(element), `${config}: include の書き方を変更した場合は配置検査も更新`);
              return element.text;
            }));
          }
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
    return includes;
  }
  const { scripts } = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
  assert.deepEqual(vitestIncludes("vitest.config.ts"), [runnerPatterns.unit]);
  assert.deepEqual(vitestIncludes("vitest.rules.config.ts"), [runnerPatterns.rules]);
  assert.equal(scripts["test:cloudflare"], `node --test "${runnerPatterns.worker}"`);
  assert.equal(scripts["test:scripts"], `node --test "${runnerPatterns.scripts}"`);
});

test("全テストを担当ランナーがひとつだけ検出し、識別できるケース名を付ける", () => {
  const registered = registeredFiles(cwd);
  for (const [runner, files] of Object.entries(registered)) {
    assert.ok(files.size > 0, `テスト探索範囲を確認: ${runner}`);
  }
  const candidates = testFiles("**/*.{test,spec}.{js,jsx,ts,tsx,mjs,cjs,mts,cts}");
  const problems = candidates.flatMap(path => {
    const problem = layoutProblem(path, registered);
    return problem ? [`${path}: ${problem}`] : literalTitleProblems(path, readFileSync(join(cwd, path), "utf8"));
  });
  assert.deepEqual(problems.sort(), []);
});

test("ランナーが拾わない名前や配置と対象外の領域を検出する", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "beyrate-test-layout-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const cases = [
    ["apps/public-web/src/test/view.test.tsx", true],
    ["apps/public-web/src/test/view.spec.tsx", false],
    ["packages/shared/src/no-folder.test.ts", false],
    ["cloudflare-data/storage/test/worker.test.mjs", true],
    ["cloudflare-data/storage/worker.test.mjs", false],
    ["scripts/test/nested/tool.test.mjs", true],
    ["scripts/subfolder/test/tool.test.mjs", false],
    ["scripts/test/tool.test.ts", false],
    ["tests/firestore-rules.test.ts", true],
    ["tests/firestore-player-auth-rest.test.mjs", true],
    ["tests/another-rules.test.ts", false],
    ["misc/test/new.test.ts", false],
  ];
  for (const [path] of cases) {
    const filename = join(folder, path);
    mkdirSync(dirname(filename), { recursive: true });
    writeFileSync(filename, "");
  }
  const registered = registeredFiles(folder);
  for (const [path, expected] of cases) {
    assert.equal(!layoutProblem(path, registered), expected, path);
  }
  assert.equal(testFiles("**/*.{test,spec}.{js,jsx,ts,tsx,mjs,cjs,mts,cts}", folder).length, cases.length);
});

test("空・仮のケース名と同じブロックの重複だけを検出する", () => {
  const file = "sample.test.ts";
  const sample = [
    'it("  ", () => {});',
    'it.each([1])("動作確認", () => {});',
    'it("空なら一覧を出さない", () => {});',
    'test.skip("空なら一覧を出さない", () => {});',
    'describe("別の画面", () => { it("空なら一覧を出さない", () => {}); });',
    'test("値がない");',
    'it(buildName(input), () => {});',
    'test.extend({});',
  ].join("\n");
  assert.deepEqual(literalTitleProblems(file, sample), [
    file + ":1: 空のテスト名",
    file + ":2: 期待する結果がない仮のテスト名",
    file + ":4: 同じブロックに重複したテスト名: 空なら一覧を出さない",
  ]);
});
