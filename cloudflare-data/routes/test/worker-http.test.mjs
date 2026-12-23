import { readPublicationCatalog } from "../../storage/static-data-catalog.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { battleBatchHttpOutcome } from "../public-routes.mjs";
import { readRequestTextWithLimit, respond, respondWorkerError } from "../worker-http.mjs";
import { PublicWorkerError, PublicationConflictError, PublicationRequestError } from "../../publication/publication-errors.mjs";
import { CoordinatorError } from "../../publication/static-publication-coordinator.mjs";

const allowedOrigin = "https://workspace.example.test";
const unrelatedOrigin = "https://elsewhere.example.test";
const env = { ALLOWED_ORIGINS: allowedOrigin };

test("JSONの成功・エラー応答に同じ形式・非キャッシュ指定を付ける", async () => {
  const request = new Request("https://local.example.test/api/synthetic", { headers: { origin: allowedOrigin } });
  const ok = respond(request, env, { sample: true });
  const conflict = respondWorkerError(request, env, new PublicationConflictError());
  for (const response of [ok, conflict]) {
    assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("access-control-allow-origin"), allowedOrigin);
    assert.equal(response.headers.get("vary"), "Origin");
  }
  assert.equal(ok.status, 200);
  assert.equal(conflict.status, 409);
  assert.equal(typeof (await conflict.json()).error, "string");
});

test("未許可のOriginにはCORSを付けず、業務エラーの応答形式は維持する", async () => {
  const request = new Request("https://local.example.test/api/synthetic", { headers: { origin: unrelatedOrigin } });
  const response = respondWorkerError(request, env, new PublicationRequestError("合成の確認項目", 400));
  assert.equal(response.status, 400);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.deepEqual(await response.json(), { error: "合成の確認項目" });
});

test("同じ文言でも公開制御・要求エラーの既定または指定ステータスをHTTP応答に保持する", async () => {
  const request = new Request("https://local.example.test/api/synthetic");
  const message = "合成の確認項目";
  const cases = [
    [new CoordinatorError(message), 409],
    [new CoordinatorError(message, 400), 400],
    [new CoordinatorError(message, 503), 503],
    [new PublicationRequestError(message), 400],
    [new PublicationRequestError(message, 503), 503],
  ];
  for (const [error, status] of cases) {
    const response = respondWorkerError(request, env, error);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { error: message });
  }
});

test("形式エラー・既知の入力エラー・その他のエラーで従来の応答を返す", async () => {
  const request = new Request("https://local.example.test/api/synthetic", { headers: { origin: allowedOrigin } });
  const cases = [
    [new SyntaxError("合成の形式詳細"), 400, "JSONの形式が不正です。"],
    [new PublicWorkerError("合成の入力が不足しています。"), 400, "合成の入力が不足しています。"],
    [new PublicWorkerError("合成のお知らせ"), 401, "合成のお知らせ"],
    [new Error("合成の秘密情報が不足しています。"), 400, "処理に失敗しました。"],
    [new Error("synthetic dependency secret"), 401, "処理に失敗しました。"],
    [new Error("公開ファイルが25MiBを超えています。"), 400, "公開ファイルが25MiBを超えています。"],
    ["合成の例外値", 401, "処理に失敗しました。"],
  ];
  for (const [error, status, message] of cases) {
    const response = respondWorkerError(request, env, error);
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: message });
  }
});

test("入力上限は文字数ではなくUTF-8バイトで照合し、境界に収まる通常のJSONを返す", async () => {
  const body = JSON.stringify({ name: "合成大会" });
  const exactBytes = new TextEncoder().encode(body).byteLength;
  assert.ok(exactBytes > body.length);
  const request = () => new Request("https://local.example.test/api/synthetic", { method: "POST", body });
  const message = "合成のサイズ上限です。";
  assert.equal(await readRequestTextWithLimit(request(), exactBytes, message), body);
  let response;
  try {
    await readRequestTextWithLimit(request(), exactBytes - 1, message);
    assert.fail("容量上限の照合が必要");
  } catch (error) {
    assert.ok(error instanceof PublicationRequestError);
    response = respondWorkerError(request(), env, error);
  }
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: message });
});

test("大きなJSONの変換区切りに絵文字があっても、デコード後の本文とUTF-8上限を維持する", async () => {
  const prefix = '{"label":"';
  const label = "A".repeat(16 * 1024 - prefix.length - 1) + "🏆" + "合成大会".repeat(5000);
  const body = JSON.stringify({ label });
  const exactBytes = new TextEncoder().encode(body).byteLength;
  const request = () => new Request("https://local.example.test/api/synthetic", { method: "POST", body });
  assert.equal(await readRequestTextWithLimit(request(), exactBytes, "上限超過"), body);
  await assert.rejects(readRequestTextWithLimit(request(), exactBytes - 1, "上限超過"),
    (error) => error instanceof PublicationRequestError && error.status === 413 && error.message === "上限超過");
});

test("詳細対戦は新規受理で201、同じ投稿の再利用で200を返し、本文は同じ投稿本体にする", async () => {
  const batch = {
    version: 1,
    "batch-id": "00000000-0000-4000-8000-000000000101",
    "owner-id": "fixture-owner",
    "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
    "right-bey": { parts: ["Bl-B", "Ra-B", "Bi-B"] },
    events: Array.from({ length: 50 }, () => ({ side: "left", finish: "spin" })),
    "created-at": "2026-11-26T00:00:00Z",
  };
  const request = new Request("https://local.example.test/api/synthetic", { method: "POST" });

  for (const [reused, expectedStatus] of [[false, 201], [true, 200]]) {
    const { status, body } = battleBatchHttpOutcome({ reused, value: batch, revision: 8 });
    const response = respond(request, env, body, status);
    assert.equal(response.status, expectedStatus);
    assert.deepEqual(await response.json(), batch);
  }
});

test("配信カタログの依存失敗と要求JSONの入力不備を区別する", async () => {
  const request = new Request("https://example.test/api");
  const state = { "catalog-digest": "a".repeat(64) };
  for (const [cause, status] of [
    [new Error("合成の配信元停止"), 401],
    [new SyntaxError("合成の依存先デコード失敗"), 400],
  ]) {
    try {
      await readPublicationCatalog({ async fetch() { throw cause; } }, state);
      assert.fail("配信元エラーが必要");
    } catch (error) {
      assert.ok(error instanceof PublicationRequestError);
      const response = respondWorkerError(request, {}, error);
      assert.equal(response.status, status);
      assert.deepEqual(await response.json(), { error: "確定済み静的データ一覧を読み取れません。" });
    }
  }
  await assert.rejects(readPublicationCatalog(undefined, state), {
    message: "静的データの読み取り設定が不足しています。",
    status: 400,
  });
  const badJson = respondWorkerError(request, {}, new SyntaxError("合成の利用者JSONのエラー"));
  assert.equal(badJson.status, 400);
  assert.deepEqual(await badJson.json(), { error: "JSONの形式が不正です。" });
  const response = respondWorkerError(request, {}, new PublicationRequestError("基準公開リビジョンが不正です。"));
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "基準公開リビジョンが不正です。" });
});

test("UTF-8分割受信・BOM・不正バイトは従来のRequest.textと同じ結果になる", async () => {
  const input = Uint8Array.from([239, 187, 191, 65, 240, 159, 143, 134, 255, 226, 130]);
  const expected = await new Request("https://local.example.test", { method: "POST", body: input }).text();
  const size = new TextEncoder().encode(expected).byteLength;
  function request() {
    let index = 0;
    const body = new ReadableStream({
      pull(controller) {
        if (index === input.length) controller.close();
        else controller.enqueue(input.subarray(index, ++index));
      },
    });
    return new Request("https://local.example.test", { method: "POST", body, duplex: "half" });
  }
  assert.equal(await readRequestTextWithLimit(request(), size, "上限超過"), expected);
  await assert.rejects(readRequestTextWithLimit(request(), size - 1, "上限超過"), { status: 413 });
});

test("上限超過で本文の残りを待たずストリームを中断する", async () => {
  let consumed = 0;
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      consumed++;
      controller.enqueue(new Uint8Array(512).fill(65));
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 });
  const request = new Request("https://local.example.test", { method: "POST", body, duplex: "half" });
  await assert.rejects(readRequestTextWithLimit(request, 1024, "上限超過"), { status: 413 });
  assert.equal(consumed, 3);
  assert.equal(cancelled, true);
});
