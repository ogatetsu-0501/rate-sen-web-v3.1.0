import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

function readConfig(name, source) {
  const result = ts.parseConfigFileTextToJson(name, source);
  assert.ok(!result.error, name + ": 設定を読み取れません");
  return result.config;
}

function hasR2(config) {
  return Object.hasOwn(config, "r2_buckets") ||
    Object.values(config.env ?? {}).some(hasR2);
}

function isStaticConfig(config) {
  return config.main === "./static-entry.mjs" &&
    config.assets?.binding === "STATIC_ASSETS" &&
    config.durable_objects?.bindings?.some(({ name }) => name === "PUBLICATION_COORDINATOR") &&
    !hasR2(config) &&
    Object.values(config.env ?? {}).every((env) => !Object.hasOwn(env, "main") || env.main === config.main);
}

test("現行WorkerにR2がなく、既定名の旧配備設定も置かない", async () => {
  const directory = new URL("../../cloudflare-data/", import.meta.url);
  const load = async (name) => readConfig(name, await readFile(new URL(name, directory), "utf8"));
  const current = await load("wrangler.static.jsonc");
  await assert.rejects(load("wrangler.jsonc"), { code: "ENOENT" });

  assert.ok(isStaticConfig(current), "現行設定の入口・静的データ・排他・R2分離");
  const legacyEntry = "./entry.mjs";
  assert.equal(isStaticConfig({ ...current, main: legacyEntry }), false);
  const sample = [{ binding: "DUMMY_R2", bucket_name: "fixture" }];
  assert.equal(isStaticConfig({ ...current, r2_buckets: sample }), false);
  assert.equal(isStaticConfig({ ...current, env: { preview: { r2_buckets: sample } } }), false);
  assert.equal(isStaticConfig({ ...current, env: { preview: { main: legacyEntry } } }), false);
});
