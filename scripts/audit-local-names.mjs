import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const sourceRoots = ["apps", "packages", "cloudflare-data", "scripts"];
const ignoredDirectories = new Set(["test", "tests", "node_modules", "dist", "coverage", "quality-reports"]);
const sourceFile = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;
const nonRuntimeFile = /\.(?:d|test|spec)\.[^.]+$/;
const camelName = /^[a-z][a-zA-Z0-9]*$/;
const pascalName = /^[A-Z][a-zA-Z0-9]*$/;
const constantName = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
const discardedName = /^(?:_|_[a-z][a-zA-Z0-9]*)$/;

// 外部コンストラクターと動的JSXタグに結びつく既存の名前だけを例外にする。
const printComponents = new Set(["LeagueSheet", "BlankLeagueTemplatePanel"]);
const pascalParameters = new Map([
  ["apps/public-web/src/features/statistics/components/ChartJsCanvas.tsx", "Chart"],
  ["apps/workspace-web/src/components/WorkspaceLoadingPanel.tsx", "Tag"],
]);

function listSources(directory, recursive = true) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory() && recursive && !ignoredDirectories.has(entry.name)) {
      return listSources(path);
    }
    return entry.isFile() && sourceFile.test(entry.name) && !nonRuntimeFile.test(entry.name) ? [path] : [];
  });
}

/** 名前の命名規約のみを検査。JSONキーやインポート名は変換せず、TSXのコンポーネント候補は別に数える。 */
export function auditLocalNames(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const counts = { camel: 0, constants: 0, components: 0, aliases: 0, discarded: 0, other: 0 };
  const differences = [];
  const componentCandidates = [];
  const isJsx = /\.[jt]sx$/.test(file);

  function inspect(name, role, isConstant = false) {
    if (!ts.isIdentifier(name)) {
      if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
        for (const item of name.elements) {
          if (ts.isBindingElement(item)) inspect(item.name, role, isConstant);
        }
      }
      return;
    }
    const spelling = name.text;
    const line = source.getLineAndCharacterOfPosition(name.getStart(source)).line + 1;
    if (camelName.test(spelling)) counts.camel++;
    else if (isConstant && constantName.test(spelling)) counts.constants++;
    else if (role !== "function" && discardedName.test(spelling)) counts.discarded++;
    else if (role === "parameter" && pascalParameters.get(file) === spelling) counts.aliases++;
    else if (isConstant && file === "scripts/print-smoke.mjs" && printComponents.has(spelling)) counts.aliases++;
    else if (isJsx && (role === "function" || isConstant) && pascalName.test(spelling)) {
      counts.components++;
      componentCandidates.push({ name: spelling, line });
    } else {
      counts.other++;
      differences.push({ name: spelling, line, role });
    }
  }

  function visit(node) {
    if (ts.isVariableDeclaration(node)) {
      const isConstant = ts.isVariableDeclarationList(node.parent)
        && !!(node.parent.flags & ts.NodeFlags.Const);
      inspect(node.name, "binding", isConstant);
    } else if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node)) && node.name) {
      inspect(node.name, ts.isMethodDeclaration(node) ? "method" : "function");
    } else if (ts.isParameter(node)) {
      inspect(node.name, "parameter");
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return { counts, differences, componentCandidates };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = fileURLToPath(new URL("..", import.meta.url));
  const files = [...listSources(repo, false), ...sourceRoots.flatMap(root => listSources(join(repo, root)))].sort();
  const totals = { files: files.length };
  const showCandidates = process.argv.includes("--show-components");
  for (const path of files) {
    const file = relative(repo, path).split(sep).join("/");
    const result = auditLocalNames(file, readFileSync(path, "utf8"));
    for (const [group, count] of Object.entries(result.counts)) totals[group] = (totals[group] ?? 0) + count;
    for (const { line, name, role } of result.differences) console.error(`${file}:${line} ${role} ${name}`);
    if (showCandidates) {
      for (const { line, name } of result.componentCandidates) console.log(`${file}:${line} ${name}`);
    }
  }
  console.log(JSON.stringify(totals));
  if (totals.other) process.exitCode = 1;
}
