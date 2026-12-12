import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { test } from "node:test";
import { printCliJson, runCliMain } from "../cli-runtime.mjs";

const fixture = resolve("fixture dir", "entry.mjs");
const moduleUrl = pathToFileURL(fixture).href;

test("importing a CLI or missing an entry path does not invoke main", async () => {
  const forbidden = () => assert.fail("must not run");
  await runCliMain(moduleUrl, forbidden, forbidden, ["node"]);
  await runCliMain(moduleUrl, forbidden, forbidden, ["node", "other.mjs", "status"]);
});

test("direct invocation preserves the argument array and delegates errors unchanged", async () => {
  const error = new Error("synthetic");
  let actual;
  await runCliMain(moduleUrl, async args => {
    assert.deepEqual(args, ["plan", "path with spaces", ""]);
    throw error;
  }, value => { actual = value; }, ["node", fixture, "plan", "path with spaces", ""]);
  assert.equal(actual, error);
});

test("JSON stdout retains two-space indentation and does not add data", () => {
  let output;
  printCliJson({ status: "fixture", revision: 2 }, value => { output = value; });
  assert.equal(output, '{\n  "status": "fixture",\n  "revision": 2\n}');
});
