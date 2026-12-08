import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import test from "node:test";

const repo = new URL("../../", import.meta.url);
const kebab = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const workerName = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.test)?\.mjs$/;
const appTs = /^[a-z][A-Za-z0-9]*\.ts$/;
const react = /^(?:[A-Z][A-Za-z0-9]*|main|index)\.tsx$/;

async function* files(root) {
  for (const entry of await readdir(new URL(root, repo), { withFileTypes: true })) {
    if (entry.name.startsWith(".") || ["node_modules", "dist"].includes(entry.name)) continue;
    const path = root + entry.name;
    yield { path, name: entry.name, directory: entry.isDirectory() };
    if (entry.isDirectory()) yield* files(path + "/");
  }
}

test("production app paths and Worker modules follow their documented naming conventions", async () => {
  const found = [];
  for (const root of ["apps/public-web/src/", "apps/workspace-web/src/"]) {
    for await (const { path, name, directory } of files(root)) {
      if (directory && path.startsWith(root + "features/") && !kebab.test(name)) found.push(path);
      if (directory || /(?:\/test\/|\.test\.|\.spec\.|\.d\.ts$|\.worker\.ts$)/.test(path)) continue;
      if ((name.endsWith(".tsx") && !react.test(name)) || (name.endsWith(".ts") && !appTs.test(name))) found.push(path);
    }
  }
  for await (const { path, name, directory } of files("cloudflare-data/")) {
    if (!directory && name.endsWith(".mjs") && !workerName.test(name)) found.push(path);
  }
  assert.deepEqual(found.sort(), [], "keep feature folders and Worker files kebab-case; use PascalCase for JSX and camelCase for app TS");
});
