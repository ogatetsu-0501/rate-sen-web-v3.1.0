import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { basename } from "node:path";

/** 通常運用入口の静的import/exportを再帰的に確認し、旧R2永続化モジュールへの依存を拒否します。 */
test("通常運用Workerは旧R2保存・移行入口を読み込まない", async () => {
  const forbidden = new Set(["worker.mjs", "entry.mjs", "publication-api.mjs", "publication-store.mjs",
    "publication-candidate-storage.mjs", "publication-deployment.mjs", "publication-domain-locks.mjs",
    "publication-domain-policy.mjs", "publication-reservation.mjs", "master-publication-receipt.mjs",
    "battle-analysis-storage.mjs", "rating-history.mjs", "static-migration.mjs", "static-battle-migration.mjs",
    "static-initial-publication.mjs",
    "migrate-tournament-snapshots.mjs", "scoped-publication.mjs", "scoped-tournament-publication.mjs",
    "scoped-parts-publication.mjs", "scoped-player-publication.mjs", "scoped-notice-publication.mjs", "tournament-proposals.mjs"]);
  const visited = new Set();
  async function visit(url) {
    if (visited.has(url.href)) return;
    visited.add(url.href);
    const name = basename(fileURLToPath(url));
    assert.ok(!url.pathname.includes("/legacy/"), "旧方式ディレクトリへの依存: " + name);
    assert.ok(!url.pathname.includes("/migration/"), "ローカル移行専用処理への依存: " + name);
    assert.ok(!forbidden.has(name), "旧R2依存: " + name);
    const source = await readFile(url, "utf8");
    for (const match of source.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+\.mjs)["']/g)) {
      await visit(new URL(match[1], url));
    }
  }
  await visit(new URL("../static-entry.mjs", import.meta.url));
  assert.ok(visited.size >= 20, "依存検査が入口だけで終了していない");
});
