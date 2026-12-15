import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const modules = [
  "statistics-input.mjs",
  "part-addition-limit.mjs",
  "notice-publication-fields.mjs",
  "initial-rating-state.mjs",
];

test("公開統計・件数制約・お知らせ・初期レートの共有JSを厳格に型検査する", () => {
  const paths = modules.map(name => fileURLToPath(new URL("../../packages/shared/src/" + name, import.meta.url)));
  const program = ts.createProgram(paths, {
    allowJs: true,
    checkJs: true,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  });
  const errors = ts.getPreEmitDiagnostics(program);
  assert.equal(errors.length, 0, ts.formatDiagnostics(errors, {
    getCanonicalFileName: name => name,
    getCurrentDirectory: () => process.cwd(),
    getNewLine: () => "\n",
  }));
});
