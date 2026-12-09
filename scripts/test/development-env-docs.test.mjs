import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";

const repo = new URL("../../", import.meta.url);
const read = path => readFile(new URL(path, repo), "utf8");

test("every Vite example setting has a documented purpose", async () => {
  const [example, docs] = await Promise.all([read(".env.example"), read("docs/DEVELOPMENT_SETUP.md")]);
  const names = [...example.matchAll(/^(VITE_[A-Z0-9_]+)=/gm)].map(match => match[1]);
  assert.ok(names.length > 0, "missing Vite example settings");
  assert.equal(new Set(names).size, names.length, "duplicate Vite example settings");
  const missing = names.filter(name => !docs.includes("\x60" + name + "\x60"));
  assert.deepEqual(missing, [], "add each example setting to the development guide");
});

async function* sourceFiles(directory) {
  for (const entry of await readdir(new URL(directory, repo), { withFileTypes: true })) {
    if (entry.name.startsWith(".") || ["test", "tests", "node_modules", "dist"].includes(entry.name)) continue;
    const path = directory + entry.name;
    if (entry.isDirectory()) yield* sourceFiles(path + "/");
    else if (entry.isFile() && /(?<!\.test|\.spec)\.[cm]?[jt]sx?$/.test(entry.name)) yield path;
  }
}

test("the Vite example and direct application settings agree", async () => {
  const [example, browserWorkflow] = await Promise.all([read(".env.example"), read(".github/workflows/browser-smoke.yml")]);
  const names = new Set([...example.matchAll(/^(VITE_[A-Z0-9_]+)=/gm)].map(match => match[1]));
  const fixtureSettings = [...browserWorkflow.matchAll(/^\s+(VITE_[A-Z0-9_]+):/gm)].map(match => match[1]);
  const consumed = new Set();
  for (const dir of ["apps/public-web/src/", "apps/workspace-web/src/", "packages/"]) {
    for await (const path of sourceFiles(dir)) {
      const source = await read(path);
      for (const [, name] of source.matchAll(/\bimport\.meta\.env\s*(?:\?\.|\.)\s*(VITE_[A-Z0-9_]+)\b/g)) {
        consumed.add(name);
      }
    }
  }
  const missing = [...new Set([...consumed, ...fixtureSettings])].filter(name => !names.has(name));
  const withoutConsumer = [...names].filter(name => !consumed.has(name));
  assert.deepEqual(missing.sort(), [], "document browser setting names; never add actual credentials or values");
  assert.deepEqual(withoutConsumer.sort(), [], "example settings need an application consumer; a test or CI fixture alone is not one");
});

test("explicit Worker and CLI environment references have a documented purpose", async () => {
  const docs = await read("docs/WORKER_CLI_SETTINGS.md");
  const missing = new Set();
  for (const dir of ["cloudflare-data/", "scripts/"]) {
    for await (const path of sourceFiles(dir)) {
      if (/\/(?:legacy|migration|operations-cli)\//.test(path)) continue;
      const source = await read(path);
      for (const [, name] of source.matchAll(/\b(?:env|workerEnv|process\.env)\s*(?:\?\.|\.)\s*([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b/g)) {
        if (!docs.includes("\x60" + name + "\x60")) missing.add(name);
      }
    }
  }
  assert.deepEqual([...missing].sort(), [], "document the Worker/CLI setting name and where to keep its value");
});
