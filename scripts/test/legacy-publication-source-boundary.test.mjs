import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("通常画面から旧R2・廃止済みレート移行APIへの再接続はビルド前に止める", async () => {
  const root = await mkdtemp(join(fileURLToPath(new URL("../../", import.meta.url)), ".legacy-boundary-"));
  try {
    for (const dir of ["scripts", "apps/public-web/src", "apps/workspace-web/src"]) {
      await mkdir(join(root, dir), { recursive: true });
    }
    for (const script of ["verify-source-boundaries.mjs", "check-workspace-connection.mjs"]) {
      await copyFile(new URL("../" + script, import.meta.url), join(root, "scripts", script));
    }
    await symlink(fileURLToPath(new URL("../../node_modules", import.meta.url)), join(root, "node_modules"), "junction");
    const run = () => spawnSync(process.execPath, [join(root, "scripts/verify-source-boundaries.mjs")], { encoding: "utf8" });
    for (const app of ["public-web", "workspace-web"]) {
      const file = join(root, "apps", app, "src/fixture.ts");
      for (const path of [
        "/api/preview/static-migration/dry-run",
        "/api/preview/static-migration/apply",
        "/api/preview/static/rating-schema",
        "/api/preview/static/rating-schema?check=1",
      ]) {
        await writeFile(file, `export const path = "${path}";`);
        const result = run();
        assert.equal(result.status, 1, app + ": " + path);
        assert.match(result.stderr, /通常画面から(?:旧R2|旧レート移行) APIが参照されています/);
      }
      await writeFile(file, 'export const paths = ["/api/preview/static/status", "/api/preview/static-migration/verify"];');
      const allowed = run();
      assert.equal(allowed.status, 0, allowed.stderr);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
