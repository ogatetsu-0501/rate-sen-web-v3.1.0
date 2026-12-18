import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../../static-entry.mjs";
import { STATIC_PUBLICATION_PATHS as PATHS } from "../../../packages/shared/src/static-publication-paths.mjs";
import { handleOperationsRoutes } from "../operations-routes.mjs";
import { battleBatchHttpOutcome } from "../public-routes.mjs";
import { respond, respondWorkerError } from "../worker-http.mjs";
import { OPERATION_PATHS } from "../../operations/operation-paths.mjs";
import { PublicationRequestError } from "../../publication/publication-errors.mjs";
import { CoordinatorError } from "../../publication/static-publication-coordinator.mjs";
import { handleAdminRoutes } from "../admin-routes.mjs";

const origin = "https://workspace.example.test";
const unrelated = "https://elsewhere.example.test";
const env = { ALLOWED_ORIGINS: origin };
const active = { ...env, STATIC_PLAYER_AUTH_ENABLED: "true" };
const url = path => new URL(path, "https://static.example.test");
const request = (path, method = "GET", site = origin) => new Request(url(path), { method, headers: { origin: site } });

async function expectJson(response, status, body, allowed = true) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("access-control-allow-origin"), allowed ? origin : null);
  assert.equal(response.headers.get("vary"), allowed ? "Origin" : null);
  assert.deepEqual(await response.json(), body);
}

// 本番の認証・ストレージを要求しない入口分岐だけ、実際のWorker入口で検証する。
for (const [method, path, config, status, body] of [
  ["GET", "/api/health", env, 200, { status: "ok", mode: "preview" }],
  ["GET", "/api/not-found", env, 404, { error: "APIが見つかりません。" }],
  ["GET", PATHS.status, active, 401, { error: "Firebase IDトークンが必要です。" }],
  ["POST", PATHS.tournamentCommit, env, 409, { error: "並行稼働中のため、新配信先の更新はまだ有効化されていません。" }],
  ["GET", OPERATION_PATHS.retiredRatingSchema, active, 410, { error: "旧公開・移行APIは終了しました。" }],
]) {
  test(`現行Workerの ${method} ${path}: JSON ${status} と共通ヘッダー`, async () => {
    await expectJson(await worker.fetch(request(path, method), config), status, body);
    await expectJson(await worker.fetch(request(path, method, unrelated), config), status, body, false);
  });
}

test("OPTIONSはJSON包みではなく許可Originの空204", async () => {
  for (const site of [origin, unrelated]) {
    const response = await worker.fetch(request(PATHS.status, "OPTIONS", site), env);
    assert.equal(response.status, 204);
    assert.equal(await response.text(), "");
    assert.equal(response.headers.get("content-type"), null);
    assert.equal(response.headers.get("access-control-allow-origin"), site === origin ? origin : null);
    assert.equal(response.headers.get("access-control-allow-methods"), site === origin ? "GET,POST,OPTIONS" : null);
    assert.equal(response.headers.get("access-control-allow-headers"), site === origin ? "authorization,content-type" : null);
  }
});

test("詳細対戦の変換では新規201・再利用200で同じ投稿だけを返す", async () => {
  const batch = { "batch-id": "fixture" };
  for (const [reused, expected] of [[false, 201], [true, 200]]) {
    const { status, body } = battleBatchHttpOutcome({ reused, value: batch });
    await expectJson(respond(request(PATHS.battleBatches, "POST"), env, body, status), expected, batch);
  }
});

test("運用のロール判定と共通エラー変換は403の形を保持する", async () => {
  // 入口の認証を模擬せず、下位の運用ハンドラに合成済みの管理者アクターを渡す。
  const path = OPERATION_PATHS.verify;
  const req = request(path, "POST");
  const response = await handleOperationsRoutes(req, env, url(path), { uid: "fixture", role: "admin" }, "fixture")
    .catch(error => respondWorkerError(req, env, error));
  await expectJson(response, 403, { error: "全体公開の権限がありません。" });
});

test("共通変換で構文400・サイズ413・照合待ち503を混同しない", async () => {
  const req = request(PATHS.tournamentCommit, "POST");
  for (const [error, status, message] of [
    [new SyntaxError("fixture"), 400, "JSONの形式が不正です。"],
    [new PublicationRequestError("入力が大きすぎます。", 413), 413, "入力が大きすぎます。"],
    [new CoordinatorError("配信結果の照合が必要です。", 503), 503, "配信結果の照合が必要です。"],
  ]) {
    await expectJson(respondWorkerError(req, env, error), status, { error: message });
  }
});

test("管理の確定版GETでは版指定の不備と反映待ちをHTTP応答で区別する", async () => {
  const cases = [
    ["", { revision: 7 }, 400, "基準公開リビジョンが不正です。", 0],
    ["?revision=8", { revision: 7 }, 409, "確定済み公開版を確認できません。", 1],
    ["?revision=7", { revision: 7, reservation: { phase: "activation" } }, 409, "確定済み公開版を確認できません。", 1],
  ];
  for (const [query, state, status, message, expectedReads] of cases) {
    let reads = 0;
    const config = { ...env, PUBLICATION_COORDINATOR: {
      idFromName: name => name,
      get: () => ({ fetch: async (_url, options) => {
        assert.equal(JSON.parse(options.body).action, "status");
        reads++;
        return Response.json(state);
      } }),
    } };
    const path = PATHS.ratingHistory + query;
    const req = request(path);
    const response = await handleAdminRoutes(req, config, url(path), { uid: "fixture", role: "admin" }, "fixture")
      .catch(error => respondWorkerError(req, config, error));
    await expectJson(response, status, { error: message });
    assert.equal(reads, expectedReads);
  }
});

test("公開状態と確定版照合の通信失敗は内部文言を返さず従来のコードを保持する", async () => {
  for (const [path, action, input] of [
    [PATHS.status, "status-for-owner", { owner: "fixture" }],
    [PATHS.ratingHistory + "?revision=7", "status", {}],
  ]) {
    for (const [cause, status, message] of [
      [new Error("合成通信失敗"), 401, "公開状態を取得できません。"],
      [new Error("設定確認中の合成通信失敗"), 400, "公開状態を取得できません。"],
      [Response.json({ error: "公開結果の照合待ちです。" }, { status: 409 }), 409, "公開結果の照合待ちです。"],
    ]) {
      let reads = 0;
      const config = { ...env, PUBLICATION_COORDINATOR: {
        idFromName: name => name,
        get: () => ({ fetch: async (_url, options) => {
          assert.deepEqual(JSON.parse(options.body), { action, input });
          reads++;
          if (cause instanceof Error) throw cause;
          return cause;
        } }),
      } };
      const req = request(path);
      const response = await handleAdminRoutes(req, config, url(path), { uid: "fixture", role: "admin" }, "fixture")
        .catch(error => respondWorkerError(req, config, error));
      await expectJson(response, status, { error: message });
      assert.equal(reads, 1);
    }
  }
});

test("管理GETの鍵取得失敗は通信・既知の設定エラー・応答形式を区別する", async t => {
  const path = PATHS.playerPrefix + "fixture/auth?revision=7";
  const config = { ...active, FIREBASE_PROJECT_ID: "synthetic", STATIC_MIGRATION_FREEZE: "true" };
  for (const [reply, code, hint] of [
    [new Error("合成通信失敗"), 401, "管理データの読み取り準備に失敗しました。"],
    [new Error("設定確認中の合成通信失敗"), 400, "管理データの読み取り準備に失敗しました。"],
    [new Response(null, { status: 503 }), 503, "詳細対戦分析の暗号鍵を取得できません。"],
    [Response.json({ fields: {} }), 503, "詳細対戦分析の暗号鍵が不足しています。"],
    [new Response("invalid json"), 400, "JSONの形式が不正です。"],
  ]) {
    const fetcher = t.mock.method(globalThis, "fetch", async () => {
      if (reply instanceof Error) throw reply;
      return reply;
    });
    try {
      const req = request(path);
      const response = await handleAdminRoutes(req, config, url(path), { uid: "fixture", role: "admin" }, "fixture")
        .catch(error => respondWorkerError(req, config, error));
      await expectJson(response, code, { error: hint });
      assert.equal(fetcher.mock.callCount(), 1);
    } finally {
      fetcher.mock.restore();
    }
  }
});

test("管理GETのカタログ取得・本文読取の通信エラーは既存の分類のまま案内を固定する", async () => {
  for (const [fetch, code] of [
    [async () => { throw new Error("合成取得に失敗"); }, 401],
    [async () => ({ ok: true, text: async () => { throw new Error("合成本文を確認できない"); } }), 400],
  ]) {
    const config = { ...env, PUBLICATION_COORDINATOR: {
      idFromName: name => name,
      get: () => ({ fetch: async () => Response.json({ revision: 7, "catalog-digest": "a".repeat(64) }) }),
    }, STATIC_ASSETS: { fetch } };
    const path = PATHS.players + "?revision=7";
    const req = request(path);
    const response = await handleAdminRoutes(req, config, url(path), { uid: "fixture", role: "admin" }, "fixture")
      .catch(error => respondWorkerError(req, config, error));
    await expectJson(response, code, { error: "管理用データを読み取れません。" });
  }
});

test("大会の計算・確定は外枠がオブジェクトでない通常のJSONを依存先照会前に拒否する", async () => {
  for (const [path, message] of [
    [PATHS.tournamentCalculation, "大会変更申請が不正です。"],
    [PATHS.tournamentCommit, "大会確定申請が不正です。"],
  ]) {
    let keyLookups = 0;
    const stop = new Error("ここから先は既存の申請処理");
    const synthetic = { ...env, get FIREBASE_PROJECT_ID() { keyLookups++; throw stop; } };
    const actor = { uid: "fixture", role: "admin" };
    const post = (value) => new Request(url(path), {
      method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(value),
    });
    for (const value of [null, [], false, "下書き"]) {
      const req = post(value);
      const response = await handleAdminRoutes(req, synthetic, url(path), actor, "fixture")
        .catch(error => respondWorkerError(req, synthetic, error));
      await expectJson(response, 400, { error: message });
    }
    assert.equal(keyLookups, 0);
    const proposal = { "expected-revision": 7, tournament: { "tournament-id": "fixture" }, matches: [] };
    const object = path === PATHS.tournamentCalculation ? proposal : { proposal, commit: { "expected-revision": 7 } };
    await assert.rejects(handleAdminRoutes(post(object), synthetic, url(path), actor, "fixture"), error => error === stop);
    assert.equal(keyLookups, 1);
  }
});

test("大会POSTは鍵の通信失敗だけを固定案内にし、既存のJSON・鍵エラーを保つ", async t => {
  const config = { ...active, FIREBASE_PROJECT_ID: "synthetic" };
  const hint = "大会処理に必要な鍵の読み取り準備に失敗しました。";
  for (const path of [PATHS.tournamentCalculation, PATHS.tournamentCommit]) {
    for (const [reply, status, message] of [
      [new Error("合成通信切断"), 401, hint],
      [new Error("合成の接続確認に失敗"), 400, hint],
      [new Response(null, { status: 503 }), 503, "詳細対戦分析の暗号鍵を取得できません。"],
      [Response.json({ fields: {} }), 503, "詳細対戦分析の暗号鍵が不足しています。"],
      [new Response("invalid json"), 400, "JSONの形式が不正です。"],
    ]) {
      const fetcher = t.mock.method(globalThis, "fetch", async () => {
        if (reply instanceof Error) throw reply;
        return reply;
      });
      try {
        const req = new Request(url(path), {
          method: "POST", headers: { origin, "content-type": "application/json" }, body: "{}",
        });
        const response = await handleAdminRoutes(req, config, url(path), { uid: "fixture", role: "admin" }, "fixture")
          .catch(error => respondWorkerError(req, config, error));
        await expectJson(response, status, { error: message });
        assert.equal(fetcher.mock.callCount(), 1);
      } finally {
        fetcher.mock.restore();
      }
    }
  }
});
