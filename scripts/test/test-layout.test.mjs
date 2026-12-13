import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { test } from "node:test";
import ts from "typescript";

const cwd = fileURLToPath(new URL("../../", import.meta.url));
const roots = {
  apps: "tsx?",
  packages: "tsx?",
  "cloudflare-data": "mjs",
  scripts: "mjs",
  tests: "tsx?",
};

function layoutProblem(path, root, extension) {
  if (!new RegExp(`\\.test\\.${extension}$`).test(path)) {
    return "テストランナーに対応する .test 拡張子を使う";
  }
  if (root !== "tests" && !path.split("/").slice(1, -1).includes("test")) {
    return "機能か領域の test/ に置く";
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

test("各テストをランナーが拾える拡張子・配置にし、識別できるケース名を付ける", () => {
  const problems = [];
  for (const [root, extension] of Object.entries(roots)) {
    const matches = globSync(`${root}/**/*.{test,spec}.{js,jsx,ts,tsx,mjs,cjs,mts,cts}`, {
      cwd,
      exclude: ["**/node_modules", "**/dist", "**/coverage", "**/.wrangler"],
    });
    assert.ok(matches.length > 0, `テスト探索範囲を確認: ${root}`);
    for (const raw of matches) {
      const path = raw.replaceAll("\\", "/");
      const problem = layoutProblem(path, root, extension);
      if (problem) problems.push(`${path}: ${problem}`);
      else problems.push(...literalTitleProblems(path, readFileSync(join(cwd, path), "utf8")));
    }
  }
  assert.deepEqual(problems.sort(), []);
});

test("名前・配置違反を検出し、直下のRulesテストは許可する", () => {
  assert.ok(layoutProblem("apps/public-web/src/test/view.spec.tsx", "apps", "tsx?"));
  assert.ok(layoutProblem("cloudflare-data/storage/worker.test.mjs", "cloudflare-data", "mjs"));
  assert.ok(layoutProblem("scripts/test/tool.test.ts", "scripts", "mjs"));
  assert.equal(layoutProblem("tests/firestore-rules.test.ts", "tests", "tsx?"), undefined);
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
