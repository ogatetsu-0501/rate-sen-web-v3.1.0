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

// 固定の品質CIに限定する。ホスト側のPages設定や任意のYAMLの解釈は対象外。
const browserFields = {
  VITE_WORKSPACE_ENTRY_PATH: "/fixture-workspace",
  VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL: "https://workspace-api-fixture.invalid",
  VITE_FIREBASE_API_KEY: "fixture-key-not-a-credential",
  VITE_FIREBASE_AUTH_DOMAIN: "fixture.invalid",
  VITE_FIREBASE_PROJECT_ID: "demo-beyrate-browser-fixture",
  VITE_FIREBASE_STORAGE_BUCKET: "fixture.invalid",
  VITE_FIREBASE_MESSAGING_SENDER_ID: "000000000000",
  VITE_FIREBASE_APP_ID: "1:000000000000:web:0000000000000000000000",
};

function hasOnlyFixtureFields(name, source) {
  const fields = name === "browser-smoke.yml" ? browserFields
    : name === "validate.yml" ? { VITE_FIREBASE_MEASUREMENT_ID: "G-SYNTHETIC" } : {};
  const expected = new Map(Object.entries(fields));
  for (const line of nonCommentLines(source).split(/\r?\n/)) {
    if (!/VITE_/i.test(line)) continue;
    const match = /^\s*(VITE_[A-Z0-9_]+):[ \t]*(?:"([^"]+)"|([^\s"]+))\s*$/.exec(line);
    if (!match || !expected.has(match[1]) || expected.get(match[1]) !== (match[2] ?? match[3])) return false;
    expected.delete(match[1]);
  }
  return expected.size === 0;
}

test("品質CIのVITE設定はワークフローごとの合成値だけに限定し、値は出力しない", async () => {
  for (const name of workflowNames) {
    const source = await read(`../../.github/workflows/${name}`);
    assert.ok(hasOnlyFixtureFields(name, source), name);
    for (const extra of [
      "VITE_BATTLE_ANALYSIS_DATA_BASE_URL: https://other.invalid",
      "VITE_STATIC_PLAYER_AUTH_ENABLED: true",
      "run: VITE_WORKSPACE_ENTRY_PATH=/other npm run build",
      'run: echo "VITE_FIREBASE_PROJECT_ID=other" >> "$GITHUB_ENV"',
    ]) {
      assert.equal(hasOnlyFixtureFields(name, source + "\n" + extra), false, name);
    }
  }
});

test("Browser Smokeは合成設定の欠落・差し替え・同名の二重指定を許さない", async () => {
  const name = "browser-smoke.yml";
  const source = await read(`../../.github/workflows/${name}`);
  for (const [key, fixture] of Object.entries(browserFields)) {
    const lines = source.split(/\r?\n/).filter(line => !line.trimStart().startsWith(key + ":"));
    assert.equal(hasOnlyFixtureFields(name, lines.join("\n")), false, key);
    assert.equal(hasOnlyFixtureFields(name, source.replace(fixture, "other.invalid")), false, key);
    assert.equal(hasOnlyFixtureFields(name, source + "\n" + key + ": " + fixture), false, key);
  }
});
