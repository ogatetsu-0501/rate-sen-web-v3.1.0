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

test("並行稼働中は新配信先の通常更新を停止し、初回登録と署名付き準備の認証経路は維持する", async () => {
  const env = { FIREBASE_PROJECT_ID: "beyrate-prod" };
  const updates = ["/api/preview/static/battle-analysis/batches", "/api/preview/static/tournament-commit",
    "/api/preview/static/tournament-calculation", "/api/preview/static/players/add", "/api/preview/static/players/display",
    "/api/preview/static/players/0001/auth", "/api/preview/static/parts", "/api/preview/static/notices",
    "/api/preview/static/reserve", "/api/preview/static/release"];
  for (const path of updates) {
    const request = () => new Request("https://preview.example.com" + path, { method: "POST" });
    assert.equal((await worker.fetch(request(), env)).status, 409);
    assert.equal((await worker.fetch(request(), { ...env, STATIC_PLAYER_AUTH_ENABLED: "true" })).status, 401);
  }
  const preparation = ["/api/preview/static-migration/official-bootstrap", "/api/preview/static-migration/verify",
    "/api/preview/static/code-update", "/api/preview/static/code-update/reconcile",
    "/api/preview/static/writer-secret-update", "/api/preview/static/auth-activation",
    "/api/preview/static/official-resync", "/api/preview/static/official-resync/reconcile"];
  for (const path of preparation) {
    const response = await worker.fetch(new Request("https://preview.example.com" + path, { method: "POST" }), env);
    assert.equal(response.status, 401);
  }
});

/** 形式統一後の移行APIは、読取り・書込みとも認証やストレージに接続せず終了します。 */
test("完了済みレート形式移行APIを410で終了する", async () => {
  const path = "/api/preview/static/rating-schema";
  assert.equal(isStaticWorkerRoute(path), false);
  for (const method of ["GET", "POST"]) {
    const env = new Proxy({}, { get(_target, property) {
      assert.equal(property, "ALLOWED_ORIGINS");
      return "";
    } });
    const response = await worker.fetch(new Request("https://preview.example.com" + path, { method }), env);
    assert.equal(response.status, 410);
  }
});
