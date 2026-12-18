import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const modules = [
  "asset-manifest.mjs",
  "statistics-input.mjs",
  "uuid-format.mjs",
  "sha256-hex-format.mjs",
  "sha256-hex.mjs",
  "part-addition-limit.mjs",
  "notice-publication-fields.mjs",
  "initial-rating-state.mjs",
  "battle-analysis-count.mjs",
  "public-player-name.mjs",
  "publicationRevision.mjs",
  "rating-event-order.mjs",
  "static-publication-paths.mjs",
];

test("配備処理を呼び出さず、純粋な共有JavaScriptと公開エラー境界を厳格に型検査する", () => {
  const paths = [
    ...modules.map(name => fileURLToPath(new URL("../../packages/shared/src/" + name, import.meta.url))),
    fileURLToPath(new URL("../../cloudflare-data/publication/publication-errors.mjs", import.meta.url)),
  ];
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
