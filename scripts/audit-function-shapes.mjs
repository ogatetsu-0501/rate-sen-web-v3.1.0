import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const scopes = ["apps/public-web/src", "apps/workspace-web/src", "packages", "cloudflare-data"];
const controlKinds = new Set([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.SwitchStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.TryStatement,
  ts.SyntaxKind.ConditionalExpression,
]);
const LARGE_FUNCTION_LINE_COUNT = 90;
const DEEP_CONTROL_LEVEL_COUNT = 5;

function isSourceFile(name) {
  return /\.(ts|tsx|mjs)$/.test(name)
    && !/(^|\/)(test|__tests__|node_modules|dist|\.wrangler)\/|\.test\.|\.d\.ts$/.test(name);
}

function isFunctionWithBody(node) {
  return ts.isFunctionLike(node) && !!node.body;
}

function functionShape(node, source) {
  const start = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const end = source.getLineAndCharacterOfPosition(node.end).line + 1;
  let depth = 0;
  let jsx = 0;
  let awaitCount = 0;
  function visit(child, currentDepth) {
    if (child !== node.body && isFunctionWithBody(child)) return;
    if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) jsx += 1;
    if (ts.isAwaitExpression(child)) awaitCount += 1;
    // else-if is part of the same branch decision, not an additional level.
    const isElseIf = ts.isIfStatement(child) && child.parent?.elseStatement === child;
    const nextDepth = currentDepth + Number(controlKinds.has(child.kind) && !isElseIf);
    depth = Math.max(depth, nextDepth);
    ts.forEachChild(child, (nested) => visit(nested, nextDepth));
  }
  visit(node.body, 0);
  const name = node.name?.getText(source)
    ?? (ts.isVariableDeclaration(node.parent) ? node.parent.name.getText(source) : "<callback>");
  return { file: source.fileName, name, start, lines: end - start + 1, depth, jsx, awaitCount };
}

function inspectScope(root) {
  const files = fs.readdirSync(root, { recursive: true })
    .map((name) => name.split(path.sep).join("/"))
    .filter(isSourceFile)
    .sort();
  const functions = [];
  for (const file of files) {
    const filename = path.posix.join(root, file);
    const source = ts.createSourceFile(filename, fs.readFileSync(filename, "utf8"), ts.ScriptTarget.Latest, true);
    function inspect(node) {
      if (isFunctionWithBody(node)) functions.push(functionShape(node, source));
      ts.forEachChild(node, inspect);
    }
    inspect(source);
  }
  return {
    root,
    files: files.length,
    functions: functions.length,
    atLeast90Lines: functions.filter((item) => item.lines >= LARGE_FUNCTION_LINE_COUNT).length,
    controlDepthAtLeast5: functions.filter((item) => item.depth >= DEEP_CONTROL_LEVEL_COUNT).length,
    review: functions.filter((item) => item.lines >= LARGE_FUNCTION_LINE_COUNT || item.depth >= DEEP_CONTROL_LEVEL_COUNT),
  };
}

const includeRows = process.argv.includes("--list");
const result = scopes.map(inspectScope);
const summary = result.map(({ review, ...row }) => ({ ...row, ...(includeRows ? { review } : {}) }));
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
