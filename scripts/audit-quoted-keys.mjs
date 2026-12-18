// Run at a clean checkout root: node /path/to/audit-quoted-keys.mjs [--details]
// TypeScript is resolved from the checkout, not from this helper's directory.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const ts = createRequire(resolve("package.json"))("typescript");
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0")
  .filter(path => /^(apps\/[^/]+\/src\/|packages\/|cloudflare-data\/|scripts\/|[^/]+$)/.test(path)
    && /\.(ts|tsx|js|cjs|mjs)$/.test(path) && !/(\/test\/|\.d\.ts$|\.test\.)/.test(path));

function classify(key, kind) {
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)) return "kebab";
  if (kind === "IndexedAccessType" && /^[a-z][a-zA-Z0-9]*$/.test(key)) return "internalType";
  if (key === "--navigation-order") return "css";
  if (["Content-Type", "Cache-Control", "Access-Control-Allow-Origin"].includes(key)) return "http";
  if (key === "/_headers" || /^\/data\/.+\.json$/.test(key)) return "assetPath";
  if (/^\.(js|html|css|json|svg|png|webp)$/.test(key)) return "extension";
  if (key === "workers/message") return "cloudflare";
  if (key === "currentDocument.updateTime") return "firestore";
  if (["@typescript-eslint", "@typescript-eslint/no-unused-vars", "@shared", "@core", "@public", "@workspace"].includes(key)) return "toolConfig";
  return "review";
}

const summary = {};
const details = [];
for (const file of files) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  if (source.parseDiagnostics.length) throw new Error("Parse failure: " + file);
  function visit(node) {
    let key;
    let kind;
    if (ts.isPropertyAssignment(node) || ts.isPropertySignature(node)) {
      key = ts.isComputedPropertyName(node.name) ? node.name.expression : node.name;
      kind = ts.SyntaxKind[node.kind];
    } else if (ts.isElementAccessExpression(node)) {
      key = node.argumentExpression;
      kind = "ElementAccessExpression";
    } else if (ts.isIndexedAccessTypeNode(node) && ts.isLiteralTypeNode(node.indexType)) {
      key = node.indexType.literal;
      kind = "IndexedAccessType";
    }
    if (key && ts.isStringLiteralLike(key)) {
      const bucket = classify(key.text, kind);
      const counts = summary[kind] ??= { total: 0 };
      counts.total++;
      counts[bucket] = (counts[bucket] ?? 0) + 1;
      if (bucket !== "kebab" || process.argv.includes("--all")) {
        const pos = source.getLineAndCharacterOfPosition(key.getStart(source));
        details.push([file, pos.line + 1, pos.character + 1, kind, key.text, bucket]);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
const total = Object.values(summary).reduce((n, row) => n + row.total, 0);
console.log(JSON.stringify({ files: files.length, total, summary }, null, 2));
if (process.argv.includes("--details") || process.argv.includes("--all")) {
  for (const row of details) console.log(JSON.stringify(row));
}
