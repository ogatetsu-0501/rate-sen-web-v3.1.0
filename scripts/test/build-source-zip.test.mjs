import assert from "node:assert/strict";
import test from "node:test";
import { assertDistributableTree } from "../build-source-zip.mjs";

const file = path => ({ mode: "100644", path });

test("source ZIP permits known source, tests, and root configuration examples", () => {
  assert.doesNotThrow(() => assertDistributableTree([
    file(".env.example"), file(".firebaserc.example"), file("apps/public-web/src/App.tsx"),
    file("cloudflare-data/fixtures/sample-snapshot.json"), file("docs/credential-sharing-migration.md"),
  ]));
});

test("source ZIP rejects sensitive names, generated trees, and links", () => {
  for (const path of [
    "cloudflare-data/.dev.vars", "apps/.env.production",
    "docs/credentials.enc.json", "docs/service-account.json",
    "apps/public-web/dist/index.html", "scripts/private-data/export.json",
    "apps/traces/terminal.log", "scripts/archive.zip", "unknown/root.txt",
  ]) {
    assert.throws(() => assertDistributableTree([file(path)]), /対象外/);
  }
  assert.throws(() => assertDistributableTree([{ mode: "120000", path: "docs/linked" }]), /通常ファイル/);
});
