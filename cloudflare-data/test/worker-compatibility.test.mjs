import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Nodeのfetchでは動作する設定がWorkers本番でも明示的に有効になっていることを確認します。
for (const name of ["wrangler.static.jsonc", "wrangler.jsonc"]) {
  test(name + " は認証付き通信のリダイレクト拒否を有効化する", async () => {
    const source = await readFile(new URL("../" + name, import.meta.url), "utf8");
    const config = JSON.parse(source.split("\n").filter(line => !line.trimStart().startsWith("//")).join("\n"));
    assert.ok(config.compatibility_flags.includes("fetch_redirect_error"));
    assert.ok(!config.compatibility_flags.includes("no_fetch_redirect_error"));
  });
}
