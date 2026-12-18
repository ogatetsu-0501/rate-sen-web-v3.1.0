import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

// Worker・CLI・移行・テストを含めて、対象ディレクトリの実装ファイルを列挙します。
async function listModules(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", ".wrangler", "assets"].includes(entry.name)) continue;
      files.push(...await listModules(path));
    } else if (entry.isFile() && entry.name.endsWith(".mjs")) {
      files.push(path);
    }
  }
  return files;
}

test("Cloudflare実装の相対モジュール参照は移動後も存在する", async () => {
  const missing = [];
  const modules = await listModules(ROOT);
  for (const path of modules) {
    const source = await readFile(path, "utf8");
    // 静的import/export・リテラル指定の動的importを対象にします。
    for (const match of source.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+\.mjs)["']/g)) {
      const target = resolve(path, "..", match[1]);
      try {
        await access(target);
      } catch {
        missing.push(relative(ROOT, path) + " -> " + match[1]);
      }
    }
  }
  assert.ok(modules.length >= 50, "実装全体を検査できていません");
  assert.deepEqual(missing, [], "存在しない相対モジュール参照");
});
