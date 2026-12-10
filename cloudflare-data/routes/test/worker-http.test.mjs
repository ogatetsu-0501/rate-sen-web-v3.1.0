import assert from "node:assert/strict";
import { test } from "node:test";
import { respond, respondWorkerError } from "../worker-http.mjs";
import { PublicationConflictError, PublicationRequestError } from "../../publication/publication-errors.mjs";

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

test("形式エラー・既知の入力エラー・その他のエラーで従来の応答を返す", async () => {
  const request = new Request("https://local.example.test/api/synthetic", { headers: { origin: allowedOrigin } });
  const cases = [
    [new SyntaxError("合成の形式詳細"), 400, "JSONの形式が不正です。"],
    [new Error("合成の入力が不足しています。"), 400, "合成の入力が不足しています。"],
    [new Error("合成のお知らせ"), 401, "合成のお知らせ"],
    ["合成の例外値", 401, "処理に失敗しました。"],
  ];
  for (const [error, status, message] of cases) {
    const response = respondWorkerError(request, env, error);
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: message });
  }
});
