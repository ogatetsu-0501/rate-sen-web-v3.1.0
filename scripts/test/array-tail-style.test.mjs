import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import ts from "typescript";

function getTailReads(name, content) {
  const source = ts.createSourceFile(name, content, ts.ScriptTarget.Latest, true);
  const lines = [];
  function visit(node) {
    if (ts.isElementAccessExpression(node)) {
      const key = node.argumentExpression;
      if (key && ts.isBinaryExpression(key) && key.operatorToken.kind === ts.SyntaxKind.MinusToken &&
          ts.isPropertyAccessExpression(key.left) && key.left.name.text === "length" &&
          ts.isNumericLiteral(key.right) && key.right.text === "1" &&
          key.left.expression.getText(source) === node.expression.getText(source)) {
        const parent = node.parent;
        const isAssignmentTarget = ts.isBinaryExpression(parent) && parent.left === node &&
          parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
          parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
        const isMutation = isAssignmentTarget || ts.isDeleteExpression(parent) ||
          (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) &&
          (parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken);
        if (!isMutation) lines.push(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return lines;
}

test("tail read audit distinguishes direct reads from indexed writes", () => {
  const source = [
    "const last = items[items.length - 1];",
    "items[items.length - 1] = next;",
    "items[items.length - 1]++;",
    "const other = items[rows.length - 1];",
    "const preferred = items.at(-1);",
    "const nested = data.items[data.items.length - 1];",
  ].join("\n");
  assert.deepEqual(getTailReads("fixture.ts", source), [1, 6]);
});

const repo = new URL("../../", import.meta.url);
async function* productionSources(root) {
  for (const item of await readdir(new URL(root, repo), { withFileTypes: true })) {
    if (item.name.startsWith(".") || ["test", "tests", "__tests__", "node_modules", "dist"].includes(item.name)) continue;
    const path = root + item.name;
    if (item.isDirectory()) yield* productionSources(path + "/");
    else if (item.isFile() && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path) && !/\.(?:test|spec)\./.test(path)) yield path;
  }
}

test("source uses .at(-1) for direct last-element reads", async () => {
  const violations = [];
  for (const root of ["apps/", "packages/", "cloudflare-data/", "scripts/"]) {
    for await (const path of productionSources(root)) {
      const source = await readFile(new URL(path, repo), "utf8");
      for (const line of getTailReads(path, source)) violations.push(path + ":" + line);
    }
  }
  assert.deepEqual(violations, [], "use .at(-1) for a last-element read, not an indexed write");
});
