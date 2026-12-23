import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const sourceDirectories = ["apps/public-web/src", "apps/workspace-web/src", "packages"];
const omittedDirectories = new Set([
  "test", "tests", "__tests__", "fixture", "fixtures", "__fixtures__", "node_modules", "dist", "coverage",
]);

function sourceFiles(directory) {
  const results = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith(".") && !omittedDirectories.has(entry.name)) {
      results.push(...sourceFiles(path));
    } else if (entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.(?:d|test|spec)\.tsx?$/.test(entry.name)) {
      results.push(path);
    }
  }
  return results;
}

function mixedTypeImports(path, text) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const violations = [];
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    if (!clause || clause.isTypeOnly || !bindings || !ts.isNamedImports(bindings)) continue;
    const hasType = bindings.elements.some(element => element.isTypeOnly);
    const hasValue = !!clause.name || bindings.elements.some(element => !element.isTypeOnly);
    if (hasType && hasValue) {
      violations.push(source.getLineAndCharacterOfPosition(statement.getStart(source)).line + 1);
    }
  }
  return violations;
}

test("分離した型・実行値や副作用だけの import は通し、混在した宣言だけを報告する", () => {
  const input = [
    'import "./side-effect";',
    'import type { A, B } from "./contracts";',
    'import { type C } from "./contracts";',
    'import { fn } from "./runtime";',
    'import * as values from "./runtime";',
    'import run, { type A as RenamedA } from "./both";',
    'import { type B as RenamedB, fn as method } from "./both";',
  ].join("\n");
  assert.deepEqual(mixedTypeImports("fixture.tsx", input), [6, 7]);
});

test("公開・管理・共通の製品TS/TSXでは型と実行値を同じ import 宣言に混在させない", () => {
  const violations = [];
  for (const directory of sourceDirectories) {
    const files = sourceFiles(join(repo, directory)).sort();
    assert.ok(files.length > 0, directory);
    for (const path of files) {
      for (const line of mixedTypeImports(path, readFileSync(path, "utf8"))) {
        violations.push(`${relative(repo, path)}:${line}`);
      }
    }
  }
  assert.deepEqual(violations, [], '型だけの参照を import type に分離してください。');
});
