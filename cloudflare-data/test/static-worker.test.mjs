import test from "node:test";
import assert from "node:assert/strict";
import worker from "../static-entry.mjs";
import { isStaticWorkerRoute } from "../static-worker.mjs";

/** R2を一切提供せず、旧APIが認証・ストレージへ触れないことを検証します。 */
test("通常運用入口では凍結フラグに関係なく旧公開・再移行APIを410で終了する", async () => {
  for (const path of ["/api/preview/snapshots", "/api/preview/publications", "/api/preview/publications/deploy",
    "/api/preview/tournament-proposals", "/api/preview/rating-history", "/api/preview/battle-analysis/batches",
    "/api/preview/battle-analysis/batches/import", "/api/preview/static-migration/dry-run", "/api/preview/static-migration/apply"]) {
    const env = new Proxy({}, { get(_target, property) {
      assert.equal(property, "ALLOWED_ORIGINS");
      return "";
    } });
    const response = await worker.fetch(new Request("https://preview.example.com" + path, { method: "POST" }), env);
    assert.equal(response.status, 410);
    assert.match((await response.json()).error, /終了/);
  }
});

test("R2のない環境でも新APIと配信照合を維持し、認証なしでは拒否する", async () => {
  const env = { FIREBASE_PROJECT_ID: "beyrate-prod" };
  const paths = ["/api/preview/static/status", "/api/preview/static/players", "/api/preview/static/personal-scope",
    "/api/preview/static/battle-analysis/batches", "/api/preview/static-migration/verify", "/api/preview/static-migration/official-bootstrap"];
  for (const path of paths) {
    assert.ok(isStaticWorkerRoute(path));
    const response = await worker.fetch(new Request("https://preview.example.com" + path), env);
    assert.equal(response.status, 401);
  }
  const health = await worker.fetch(new Request("https://preview.example.com/api/health"), env);
  assert.deepEqual(await health.json(), { status: "ok", mode: "preview" });
  assert.equal((await worker.fetch(new Request("https://preview.example.com/api/unknown"), env)).status, 404);
});
