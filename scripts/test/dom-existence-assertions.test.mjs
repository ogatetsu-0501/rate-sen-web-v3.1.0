import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { findDomExistenceAssertions } from "../find-dom-existence-assertions.mjs";

test("flags direct DOM presence checks without flagging numeric, missing data, lists or a proper DOM assertion", () => {
  const source = `
    import { screen as ui, within } from "@testing-library/react";
    expect(ui.queryByText("example")).toBeNull();
    expect(within(root).getByRole("button")).not.toBeUndefined();
    expect(await ui.findByText("example")).toBeTruthy();
    expect(ui.getAllByRole("row")).toHaveLength(0);
    expect(ui.queryByText("example")).not.toBeInTheDocument();
    expect(player.result).toBeNull();
    expect(api.getById("fixture")).toBeDefined();
  `;
  const hits = findDomExistenceAssertions("fixture.test.tsx", source);
  assert.equal(hits.length, 3);
  assert.match(hits[0], /:3:.*toBeNull/);
  assert.match(hits[1], /:4:.*toBeUndefined/);
  assert.match(hits[2], /:5:.*toBeTruthy/);
});

async function testFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await testFiles(path));
    else if (/\.(?:test|spec)\.tsx?$/.test(entry.name)) files.push(path);
  }
  return files;
}

test("application tests use the DOM matcher for direct Testing Library presence checks", async () => {
  const roots = ["public-web", "workspace-web"].map(app => fileURLToPath(new URL(`../../apps/${app}/src/`, import.meta.url)));
  const files = (await Promise.all(roots.map(testFiles))).flat().sort();
  const violations = (await Promise.all(files.map(async path =>
    findDomExistenceAssertions(path, await readFile(path, "utf8"))))).flat();
  assert.deepEqual(violations, []);
});
