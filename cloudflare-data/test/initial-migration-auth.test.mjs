import { test } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { readMigrationCredentials, signInMigrationAdmin } from "../migration/initial-migration-auth.mjs";
import { parseMigrationArguments } from "../initial-migration-cli.mjs";

test("migration defaults to read-only and requires explicit staging arguments", () => {
  const paths = ["public", "history.json", "key.json", "account.json"];
  assert.equal(parseMigrationArguments(paths).isStage, false);
  assert.equal(parseMigrationArguments([...paths, "--stage", "https://beyrate-data-preview.example.workers.dev", "test-key"]).isStage, true);
  assert.throws(() => parseMigrationArguments([...paths, "--stage"]), /Usage/);
  assert.throws(() => parseMigrationArguments([...paths, "--deploy"]), /Usage/);
});

test("migration credentials are read from stdin and sent only to Firebase Auth", async () => {
  const credentials = await readMigrationCredentials(Readable.from([JSON.stringify({ "login-id": "test-admin", password: "test-password" })]));
  const token = await signInMigrationAdmin("test-key", credentials, async (url, options) => {
    assert.equal(url, "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=test-key");
    assert.equal(options.redirect, "error");
    assert.deepEqual(JSON.parse(options.body), { email: "test-admin@rate-sen.invalid", password: "test-password", returnSecureToken: true });
    return Response.json({ idToken: "test-token" });
  });
  assert.equal(token, "test-token");
});

test("invalid credentials and authentication errors stop the migration", async () => {
  await assert.rejects(readMigrationCredentials(Readable.from(["invalid"])), /形式/);
  await assert.rejects(signInMigrationAdmin("test-key", { "login-id": "test-admin", password: "wrong" }, async () => new Response(null, { status: 400 })), /HTTP 400/);
});
