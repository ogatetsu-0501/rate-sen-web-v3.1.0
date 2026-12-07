import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import { loadPlayerAuthWriterToken, readConfiguredWriterMode } from "../auth/player-auth-writer.mjs";

const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = pair.publicKey.export({ format: "jwk" });
jwk.kid = "writer-test";
const env = {
  STATIC_PLAYER_AUTH_ENABLED: "true", STATIC_MIGRATION_FREEZE: "true",
  FIREBASE_PROJECT_ID: "test-project", PLAYER_AUTH_WRITER_API_KEY: "test-key",
  PLAYER_AUTH_WRITER_UID: "writer-uid", PLAYER_AUTH_WRITER_EMAIL: "writer@beyrate-worker.invalid",
  PLAYER_AUTH_WRITER_PASSWORD: "test-only-password-".repeat(3),
};
const modeName = "projects/test-project/databases/(default)/documents/system-config/player-auth-mode";

// 署名のある合成トークンだけを使用し、本物のFirebaseには接続しません。
function makeToken(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: "https://securetoken.google.com/test-project", aud: "test-project",
    sub: env.PLAYER_AUTH_WRITER_UID, email: env.PLAYER_AUTH_WRITER_EMAIL, exp: now + 3600, iat: now - 1,
    auth_time: now - 1, "player-auth-writer": true, ...overrides };
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const source = encode({ alg: "RS256", kid: jwk.kid }) + "." + encode(claims);
  return source + "." + createSign("RSA-SHA256").update(source).sign(pair.privateKey).toString("base64url");
}
function mock({ token = makeToken(), localId = env.PLAYER_AUTH_WRITER_UID, loginStatus = 200,
  modeStatus = 200, modeUid = env.PLAYER_AUTH_WRITER_UID, phase = "active" } = {}) {
  const calls = [];
  return { calls, token, async fetcher(url, options) {
    calls.push(url);
    if (url.startsWith("https://identitytoolkit.googleapis.com/")) {
      assert.equal(options.redirect, "error");
      assert.equal(options.cache, "no-store");
      assert.deepEqual(JSON.parse(options.body), { email: env.PLAYER_AUTH_WRITER_EMAIL,
        password: env.PLAYER_AUTH_WRITER_PASSWORD, returnSecureToken: true });
      return Response.json({ localId, idToken: token, refreshToken: "unused-secret" }, { status: loginStatus });
    }
    if (url.includes("/service_accounts/")) return Response.json({ keys: [jwk] });
    if (url === "https://firestore.googleapis.com/v1/" + modeName) {
      assert.deepEqual(options.headers, { authorization: "Bearer " + token });
      return Response.json({ name: modeName, fields: { "writer-uid": { stringValue: modeUid }, phase: { stringValue: phase } } }, { status: modeStatus });
    }
    assert.fail("unexpected request");
  } };
}

test("専用UID・署名・プロジェクト・クレームと切替文書が一致した場合だけトークンを取得する", async () => {
  const { token, calls, fetcher } = mock();
  assert.equal(await loadPlayerAuthWriterToken(env, fetcher), token);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(url => !url.includes(env.PLAYER_AUTH_WRITER_PASSWORD)));
});

test("未設定・短いパスワード・選手ログイン用ドメイン・未切替フラグでは通信しない", async () => {
  for (const changes of [{ PLAYER_AUTH_WRITER_UID: "" }, { PLAYER_AUTH_WRITER_PASSWORD: "short" },
    { PLAYER_AUTH_WRITER_EMAIL: "writer@rate-sen.invalid" }, { STATIC_MIGRATION_FREEZE: "false" },
    { STATIC_PLAYER_AUTH_ENABLED: "false" }]) {
    await assert.rejects(() => loadPlayerAuthWriterToken({ ...env, ...changes }, () => assert.fail("通信禁止")), { status: 503 });
  }
});

test("他UID・他プロジェクト・クレーム欠損・署名不正・期限切迫は切替文書を読む前に拒否する", async () => {
  const invalid = [makeToken({ sub: "other" }), makeToken({ aud: "other" }), makeToken({ "player-auth-writer": false }),
    makeToken({ email: "other@beyrate-worker.invalid" }), makeToken({ exp: Math.floor(Date.now()/1000) + 10 })];
  const signed = makeToken();
  invalid.push(signed.slice(0, signed.lastIndexOf(".") + 1) + "AAAA");
  for (const token of invalid) {
    const { calls, fetcher } = mock({ token });
    await assert.rejects(() => loadPlayerAuthWriterToken(env, fetcher), { status: 503 });
    assert.ok(!calls.some(url => url.includes("firestore.googleapis.com")));
  }
  const { calls, fetcher } = mock({ localId: "other" });
  await assert.rejects(() => loadPlayerAuthWriterToken(env, fetcher), { status: 503 });
  assert.equal(calls.length, 1);
});

test("認証失敗・切替文書未作成・UID不一致ではトークンを返さない", async () => {
  for (const options of [{ loginStatus: 400 }, { modeStatus: 404 }, { modeStatus: 403 }, { modeUid: "other" }, { phase: "migration-pending" }, { phase: "" }, { phase: "unknown" }]) {
    const { fetcher } = mock(options);
    await assert.rejects(() => loadPlayerAuthWriterToken(env, fetcher), { status: 503 });
  }
});

test("ネットワークエラーの秘密情報を外部へ返さない", async () => {
  await assert.rejects(() => loadPlayerAuthWriterToken(env, () => { throw new Error(env.PLAYER_AUTH_WRITER_PASSWORD); }),
    error => error.status === 503 && !error.message.includes(env.PLAYER_AUTH_WRITER_PASSWORD));
});

test("移行中は専用切替文書の照合だけ可能で、原本操作用トークンを返さない", async () => {
  const { fetcher, token } = mock({ phase: "migration-pending" });
  const checked = await readConfiguredWriterMode({ ...env, STATIC_PLAYER_AUTH_ENABLED: "false" }, fetcher);
  assert.equal(checked.token, token);
  assert.equal(checked.fields.phase.stringValue, "migration-pending");
  await assert.rejects(() => loadPlayerAuthWriterToken(env, fetcher), { status: 503 });
});
