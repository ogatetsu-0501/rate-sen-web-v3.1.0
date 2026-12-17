import test from "node:test";
import assert from "node:assert/strict";
import worker from "../static-entry.mjs";
import { isStaticWorkerRoute } from "../static-worker.mjs";
import { OPERATION_PATHS as OP_PATHS } from "../operations/operation-paths.mjs";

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

/** 認証切替後の再移行を、外部認証・保存処理に接続する前に停止します。 */
test("認証切替後は初回移行を拒否し、照合・復旧・通常運用経路を維持する", async () => {
  const env = { STATIC_PLAYER_AUTH_ENABLED: "true", ALLOWED_ORIGINS: "" };
  const blocked = [
    ["GET", "/api/preview/static-migration/official-bootstrap"],
    ["POST", "/api/preview/static-migration/official-bootstrap"],
    ["POST", "/api/preview/static/official-resync"],
    ["POST", "/api/preview/static/auth-activation"],
  ];
  for (const [method, path] of blocked) {
    const guarded = new Proxy(env, { get(target, property) {
      assert.ok(["STATIC_PLAYER_AUTH_ENABLED", "ALLOWED_ORIGINS"].includes(property));
      return target[property];
    } });
    const response = await worker.fetch(new Request("https://preview.example.com" + path, { method }), guarded);
    assert.equal(response.status, 410);
    assert.match((await response.json()).error, /終了/);
  }

  // これらの経路は従来の認証へ進むため、未認証の要求は401になります。
  const preserved = [
    ["POST", "/api/preview/static-migration/verify"],
    ["GET", "/api/preview/static/official-resync/receipt"],
    ["POST", "/api/preview/static/official-resync/reconcile"],
    ["GET", "/api/preview/static/auth-activation"],
    ["GET", "/api/preview/static/r2-retirement"],
    ["POST", "/api/preview/static/r2-retirement"],
    ["POST", "/api/preview/static/code-update"],
    ["POST", "/api/preview/static/writer-secret-update"],
    ["POST", "/api/preview/static/reserve"],
  ];
  for (const [method, path] of preserved) {
    const response = await worker.fetch(new Request("https://preview.example.com" + path, { method }), env);
    assert.equal(response.status, 401, path);
  }
});

/** 古い画面や復旧CLIが残っていても、切替状態によって適用と照合を混同しません。 */
test("移行の適用は厳密な切替値でのみ閉じ、コード更新の結果確認は切替前後で維持する", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("この検査から外部通信を行いません");
  });
  const request = (method, path) => new Request("https://preview.example.invalid" + path, { method });
  for (const flag of [undefined, "false", "TRUE", " true ", "true"]) {
    const env = { STATIC_PLAYER_AUTH_ENABLED: flag, ALLOWED_ORIGINS: "" };
    const status = flag === "true" ? 410 : 401;
    for (const path of [OP_PATHS.officialBootstrap, OP_PATHS.officialResync, OP_PATHS.authActivation]) {
      assert.equal((await worker.fetch(request("POST", path), env)).status, status, path);
    }
    for (const [method, path] of [
      ["GET", OP_PATHS.codeUpdateBase],
      ["GET", OP_PATHS.codeUpdateReceipt],
      ["POST", OP_PATHS.codeUpdateReconcile],
    ]) {
      assert.equal((await worker.fetch(request(method, path), env)).status, 401, path);
    }
  }
  assert.equal(network.mock.callCount(), 0);
});
