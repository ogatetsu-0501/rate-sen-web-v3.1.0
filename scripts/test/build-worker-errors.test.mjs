import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import test from "node:test";

const cli = fileURLToPath(new URL("../build-worker.mjs", import.meta.url));

function run(npmCli, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    env: { ...process.env, npm_execpath: npmCli, CF_API_TOKEN: "synthetic-no110-secret" },
  });
}

function assertError(result, status, code) {
  assert.equal(result.status, status);
  assert.equal(result.stdout, "");
  const lines = result.stderr.trim().split("\n");
  assert.equal(lines.length, 1);
  const diagnostic = JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(diagnostic), ["stage", "code", "message"]);
  assert.equal(diagnostic.stage, "build-worker");
  assert.equal(diagnostic.code, code);
  assert.ok(diagnostic.message);
  assert.doesNotMatch(result.stderr, /synthetic-no110-secret/);
}

test("invalid arguments and existing output log only fixed diagnostics", () => {
  assertError(run("unused", "--synthetic-no110-secret"), 1, "invalid-invocation");
  assertError(run("unused", fileURLToPath(new URL(".", import.meta.url))), 1, "output-exists");
});

test("local build failure logs a diagnostic and preserves child exit status; success stays quiet", () => {
  const dir = mkdtempSync(join(tmpdir(), "beyrate-build-log-"));
  try {
    const executable = join(dir, "fake-npm.mjs");
    const output = join(dir, "synthetic-no110-secret");
    writeFileSync(executable, 'process.exit(process.env.CF_API_TOKEN ? 99 : 7);\n');
    assertError(run(executable, output), 7, "build-failed");
    writeFileSync(executable, 'process.exit(process.env.CF_API_TOKEN ? 99 : 0);\n');
    const result = run(executable, output);
    assert.equal(result.status, 0);
    assert.equal(result.stderr, "");
  } finally {
    rmSync(dir, { recursive: true });
  }
});
