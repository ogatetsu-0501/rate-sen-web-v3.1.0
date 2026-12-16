import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("通常画面への旧R2移行の再接続はビルド前の検査で止める", async () => {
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
      for (const path of ["/api/preview/static-migration/dry-run", "/api/preview/static-migration/apply"]) {
        await writeFile(file, `export const path = "${path}";`);
        const result = run();
        assert.equal(result.status, 1);
        assert.match(result.stderr, /通常画面から旧R2 APIが参照されています/);
      }
      await writeFile(file, 'export const path = "/api/preview/static/status";');
      assert.equal(run().status, 0);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
