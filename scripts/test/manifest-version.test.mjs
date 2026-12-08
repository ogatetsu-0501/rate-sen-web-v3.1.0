import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const readJson = async name => JSON.parse(await readFile(new URL(name, root), "utf8"));

test("package.json is the version source for both npm lockfile root records", async () => {
  const [manifest, lock] = await Promise.all([readJson("package.json"), readJson("package-lock.json")]);
  assert.ok(typeof manifest.version === "string" && manifest.version.length > 0, "package.json is missing version");
  assert.equal(lock.version, manifest.version, "root lockfile version does not match the manifest");
  assert.equal(lock.packages?.[""]?.version, manifest.version, "lockfile root package version does not match the manifest");
});
