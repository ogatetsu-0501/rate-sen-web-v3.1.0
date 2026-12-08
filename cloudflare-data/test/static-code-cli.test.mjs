import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";
import { planCodeUpdate, applyCodeUpdate, readCodeReceipt, verifyCodeUpdate, reconcileCodeUpdate } from "../static-code-cli.mjs";
import { codeUpdateMessage } from "../operations/static-code-signature.mjs";

const bundle = Buffer.from("export default { fetch() { return new Response('ok'); } };");
const key = Buffer.alloc(32, 17).toString("base64");
const base = { "expected-revision": 7, "expected-active": {
  versionId: "00000000-0000-4000-8000-000000000001", deploymentId: "00000000-0000-4000-8000-000000000002",
}, "catalog-digest": "a".repeat(64) };
const receipt = { status: "published", revision: 7, active: {
  versionId: "00000000-0000-4000-8000-000000000003", deploymentId: "00000000-0000-4000-8000-000000000004",
}, "catalog-digest": base["catalog-digest"] };
const confirm = "PUBLISH_VERIFIED_CODE";

/** ローカルCLIからのネットワークを模擬し、実際の配信を行わない。 */
function setup() {
  const calls = [];
  let active = base;
  let updateToken;
  let shouldLoseResponse = false;
  async function fetcher(url, options) {
    const parsed = new URL(url);
    assert.equal(parsed.origin, "https://beyrate-data-preview.ogatetsushop.workers.dev");
    assert.equal(options.headers.authorization, "Bearer test-token");
    assert.equal(options.redirect, "error");
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ path: parsed.pathname, method: options.method });
    if (parsed.pathname.endsWith("/code-update/base")) return Response.json(active);
    if (parsed.pathname.endsWith("/code-update")) {
      assert.equal(options.method, "POST");
      assert.equal(body.code, bundle.toString("base64"));
      assert.equal(body.signature, createHmac("sha256", Buffer.from(key, "base64")).update(codeUpdateMessage(body)).digest("hex"));
      updateToken = body["update-token"];
      active = { ...base, "expected-active": receipt.active };
      if (shouldLoseResponse) throw new Error("response lost");
      return Response.json(receipt);
    }
    if (parsed.pathname.endsWith("/code-update/receipt")) {
      return updateToken === parsed.searchParams.get("token") ? Response.json(receipt) : Response.json({}, { status: 404 });
    }
    if (parsed.pathname.endsWith("/code-update/reconcile")) {
      return updateToken === body.token ? Response.json(receipt) : Response.json({}, { status: 409 });
    }
    if (parsed.pathname.endsWith("/static-migration/verify")) {
      assert.deepEqual(body, { "expected-revision": 7 });
      return Response.json({ status: "verified", revision: 7, "catalog-digest": base["catalog-digest"], "file-count": 12 });
    }
    throw new Error("unexpected request");
  }
  return { calls, fetcher, loseResponse() { shouldLoseResponse = true; }, changeBase() { active = { ...base, "expected-revision": 8 }; } };
}

test("計画は読取り専用でバンドルSHA256を固定し、配信と全JSON検証を実行する", async () => {
  const { calls, fetcher } = setup();
  const plan = await planCodeUpdate("test-token", bundle, fetcher);
  assert.equal(plan["code-digest"], createHash("sha256").update(bundle).digest("hex"));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "GET");
  assert.equal(Object.hasOwn(plan, "code"), false);
  assert.equal(Object.hasOwn(plan, "signature"), false);
  assert.deepEqual(await applyCodeUpdate("test-token", bundle, plan, key, confirm, fetcher), receipt);
  assert.deepEqual(await readCodeReceipt("test-token", plan, fetcher), receipt);
  assert.deepEqual(await verifyCodeUpdate("test-token", plan, fetcher), { ...receipt, status: "verified", "file-count": 12 });
});

test("バンドル改変、確認文字列不足、署名鍵不正、基準版変更を配信前に拒否する", async () => {
  const { calls, fetcher, changeBase } = setup();
  const plan = await planCodeUpdate("test-token", bundle, fetcher);
  await assert.rejects(() => applyCodeUpdate("test-token", Buffer.from("changed"), plan, key, confirm, fetcher), /コードが変更/);
  await assert.rejects(() => applyCodeUpdate("test-token", bundle, plan, key, "", fetcher), /確認文字列/);
  await assert.rejects(() => applyCodeUpdate("test-token", bundle, plan, "bad", confirm, fetcher), /署名鍵/);
  changeBase();
  await assert.rejects(() => applyCodeUpdate("test-token", bundle, plan, key, confirm, fetcher), /配信版が変更/);
  assert.equal(calls.some(call => call.method === "POST"), false);
});

test("配信応答喪失時は再送せず、同じトークンの確定記録を確認する", async () => {
  const { calls, fetcher, loseResponse } = setup();
  const plan = await planCodeUpdate("test-token", bundle, fetcher);
  loseResponse();
  await assert.rejects(() => applyCodeUpdate("test-token", bundle, plan, key, confirm, fetcher), /再送せず/);
  assert.deepEqual(await reconcileCodeUpdate("test-token", plan, fetcher), receipt);
  assert.equal(calls.filter(call => call.path.endsWith("/code-update") && call.method === "POST").length, 1);
  await assert.rejects(() => reconcileCodeUpdate("test-token", { ...plan, "update-token": "00000000-0000-4000-8000-000000000999" }, fetcher), /HTTP 409/);
});

test("後続公開があれば確定記録と現在の配信版を区別する", async () => {
  const { fetcher, changeBase } = setup();
  const plan = await planCodeUpdate("test-token", bundle, fetcher);
  await applyCodeUpdate("test-token", bundle, plan, key, confirm, fetcher);
  changeBase();
  assert.deepEqual(await readCodeReceipt("test-token", plan, fetcher), receipt);
  await assert.rejects(() => verifyCodeUpdate("test-token", plan, fetcher), /別の公開/);
});
