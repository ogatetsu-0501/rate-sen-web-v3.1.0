import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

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

test("各テストを対応するランナーが拾える名前と場所に置く", () => {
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
