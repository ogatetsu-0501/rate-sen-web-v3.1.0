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

test("ValidateのRulesジョブは隔離したローカルFirestoreでだけ実行する", async () => {
  const yaml = nonCommentLines(await read("../../.github/workflows/validate.yml"));
  const rulesCommand = /^\s*run:\s*npm exec -- firebase emulators:exec --project rate-sen-v31-rules-test --only firestore "vitest run --config vitest\.rules\.config\.ts"\s*$/gm;
  assert.equal([...yaml.matchAll(rulesCommand)].length, 1);
});

test("Browser Smokeでは合成Firebase設定だけを使用する", async () => {
  const yaml = nonCommentLines(await read("../../.github/workflows/browser-smoke.yml"));
  const fields = Object.fromEntries([...yaml.matchAll(/^\s*(VITE_FIREBASE_[A-Z_]+):[ \t]*([^\r\n]+)$/gm)]
    .map(([, name, value]) => [name, value.trim().replace(/^"([^"]*)"$/, "$1")]));
  assert.deepEqual(fields, {
    VITE_FIREBASE_API_KEY: "fixture-key-not-a-credential",
    VITE_FIREBASE_AUTH_DOMAIN: "fixture.invalid",
    VITE_FIREBASE_PROJECT_ID: "demo-beyrate-browser-fixture",
    VITE_FIREBASE_STORAGE_BUCKET: "fixture.invalid",
    VITE_FIREBASE_MESSAGING_SENDER_ID: "000000000000",
    VITE_FIREBASE_APP_ID: "1:000000000000:web:0000000000000000000000",
  });
});
