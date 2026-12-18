import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const workflowNames = [
  "validate.yml", "validate-cloudflare-data-preview.yml", "browser-smoke.yml", "print-smoke.yml",
];

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const nonCommentLines = source => source.split(/\r?\n/).filter(line => !/^\s*#/.test(line)).join("\n");

test("品質CIは本番環境の指定・シークレット参照・直接配備を持たない", async () => {
  for (const name of workflowNames) {
    const raw = await read(`../../.github/workflows/${name}`);
    const yaml = nonCommentLines(raw);
    assert.doesNotMatch(yaml, /^\s*environment\s*:/m, name);
    assert.doesNotMatch(yaml, /\bsecrets\s*(?:\.|\[)|\bsecrets\s*:\s*inherit\b/i, name);
    assert.doesNotMatch(yaml, /\b(?:wrangler|firebase)\s+deploy\b/i, name);
    assert.match(yaml, /^\s*contents:\s*read\s*$/m, name);

    const checkouts = yaml.split(/uses:\s*actions\/checkout@[^\r\n]+/).slice(1);
    assert.ok(checkouts.length > 0, name);
    for (const checkout of checkouts) {
      const options = checkout.split(/\r?\n\s*- (?:uses|name|run):/)[0];
      assert.match(options, /^\s*persist-credentials:\s*false\s*$/m, name);
    }
  }
});

test("現行RulesとWorkerの品質CIはエミュレーターと固定dry-runを使う", async () => {
  const pkg = JSON.parse(await read("../../package.json"));
  assert.match(pkg.scripts["test:rules"], /firebase emulators:exec --project demo-[a-z0-9-]+ --only firestore/);
  assert.equal(pkg.scripts["build:worker"], "node scripts/build-worker.mjs");
  const preview = nonCommentLines(await read("../../.github/workflows/validate-cloudflare-data-preview.yml"));
  assert.match(preview, /^\s*run:\s*npm run build:worker -- "\$RUNNER_TEMP\/beyrate-worker-bundle"\s*$/m);
});
