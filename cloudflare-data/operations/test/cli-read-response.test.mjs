import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchCliPublicDocument } from "../cli-runtime.mjs";

test("照合と退避の公開GETは認証を送らず、404応答の判断は呼出元へ渡す", async () => {
  const calls = [];
  const fixture = new Response(null, { status: 404 });
  const result = await fetchCliPublicDocument("https://fixture.invalid", "/data/catalog.json", (url, options) => {
    calls.push([url, options]);
    return fixture;
  });
  assert.equal(result, fixture);
  assert.deepEqual(calls, [["https://fixture.invalid/data/catalog.json", { method: "GET", cache: "no-store", redirect: "error" }]]);
});
