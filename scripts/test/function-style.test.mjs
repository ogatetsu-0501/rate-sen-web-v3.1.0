import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const sourceDirectories = ["apps", "packages", "cloudflare-data", "scripts"];
const omittedDirectories = new Set([
  "test", "tests", "__tests__", "fixtures", "__fixtures__", "node_modules", "dist", "coverage", "quality-reports",
]);

function sourceFiles(directory, recursive) {
  const results = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory() && recursive && !entry.name.startsWith(".") && !omittedDirectories.has(entry.name)) {
      results.push(...sourceFiles(path, true));
    } else if (entry.isFile() && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name)
      && !/\.(?:d|test|spec)\.[^.]+$/.test(entry.name)) {
      results.push(path);
    }
  }
  return results;
}

/** 型注釈や括弧は取り除いて調べるが、関数を値として渡す呼出式には入らない。 */
function getStandaloneArrow(expression) {
  let current = expression;
  while (current && (ts.isParenthesizedExpression(current) || ts.isAsExpression(current)
    || ts.isSatisfiesExpression(current) || ts.isTypeAssertionExpression(current)
    || ts.isNonNullExpression(current))) {
    current = current.expression;
  }
  return current && ts.isArrowFunction(current) ? current : undefined;
}

function auditFunctionStyle(path, text) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const violations = [];
  let moduleDeclarations = 0;
  let arrows = 0;
  function record(expression, label) {
    const arrow = getStandaloneArrow(expression);
    if (!arrow) return;
    violations.push({ label, line: source.getLineAndCharacterOfPosition(arrow.getStart(source)).line + 1 });
  }
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.body) {
      moduleDeclarations++;
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        record(declaration.initializer, declaration.name.getText(source));
      }
    } else if (ts.isExportAssignment(statement)) {
      record(statement.expression, statement.isExportEquals ? "export =" : "export default");
    }
  }
  function visit(node) {
    if (ts.isArrowFunction(node)) arrows++;
    ts.forEachChild(node, visit);
  }
  visit(source);
  return { violations, moduleDeclarations, arrows };
}

test("直接のモジュール束縛やエクスポートにあるアローをすべて報告する", () => {
  const input = [
    "const direct = () => 1, asyncDirect = async () => 2;",
    "const wrapped = ((() => 1) as () => number)!;",
    "export default (() => 3) satisfies () => number;",
  ].join("\n");
  const violations = auditFunctionStyle("fixture.ts", input).violations;
  assert.deepEqual(violations, [
    { label: "direct", line: 1 },
    { label: "asyncDirect", line: 1 },
    { label: "wrapped", line: 2 },
    { label: "export default", line: 3 },
  ]);
  assert.deepEqual(auditFunctionStyle("fixture.ts", "export = () => 4;").violations,
    [{ label: "export =", line: 1 }]);
});

test("名前付き宣言とは別に、ローカル処理とフレームワークへ渡す関数は維持する", () => {
  const input = [
    "export default function Main() { const local = () => 1; return local(); }",
    "async function* stream() { yield 1; }",
    "const Label = memo(function Label() { return <b/>; });",
    "const Lazy = lazy(() => import('./source'));",
    "const values = list.map((item) => item.id);",
    "const boot = (() => start())();",
  ].join("\n");
  assert.deepEqual(auditFunctionStyle("fixture.tsx", input),
    { violations: [], moduleDeclarations: 2, arrows: 4 });
});

test("モジュール単位の処理は関数宣言、コールバックとローカル処理は用途に応じて選ぶ", (context) => {
  const files = [...sourceFiles(repo, false), ...sourceDirectories.flatMap(root => sourceFiles(join(repo, root), true))].sort();
  const violations = [];
  let moduleDeclarations = 0;
  let arrows = 0;
  for (const file of files) {
    const name = relative(repo, file);
    const result = auditFunctionStyle(name, readFileSync(file, "utf8"));
    moduleDeclarations += result.moduleDeclarations;
    arrows += result.arrows;
    for (const entry of result.violations) violations.push(`${name}:${entry.line} ${entry.label}`);
  }
  context.diagnostic(`実装・設定${files.length}ファイル / モジュール関数宣言${moduleDeclarations} / アロー${arrows} / 直接のモジュールアロー${violations.length}`);
  assert.ok(files.length > 0 && moduleDeclarations > 0);
  assert.deepEqual(violations, [], "モジュールに直接束縛する処理はfunction宣言にする。呼出に渡すコールバックは対象外。");
});
