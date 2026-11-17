import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// 2つのHostingサイトで同じ公開URLを使い、隠しファイルは引き続き除外することを検査します。
const root = new URL("../../", import.meta.url);
const config = JSON.parse(await readFile(new URL("../../firebase.json", import.meta.url), "utf8"));
const relation = "delegate_permission/common.get_login_creds";
const oldPublic = "https://beyrate-prod.web.app";
const newPublic = "https://beyrate.pages.dev";
const oldWorkspace = "https://xaac9ba29c3824691b39e.web.app";

function associations(doc) {
  return doc.map((entry) => {
    assert.deepEqual(entry.relation, [relation]);
    assert.equal(entry.target.namespace, "web");
    return entry.target.site;
  });
}

test("一般ユーザーの旧サイトと新サイトの関係が明記されている", async () => {
  const file = new URL("../../apps/public-web/public/assetlinks.json", import.meta.url);
  const document = JSON.parse(await readFile(file, "utf8"));
  assert.deepEqual(associations(document).sort(), [oldPublic, newPublic].sort());
});

test("管理サイトの旧ドメインを記録し、未確定の新ドメインを捏造しない", async () => {
  const file = new URL("../../apps/workspace-web/public/assetlinks.json", import.meta.url);
  const document = JSON.parse(await readFile(file, "utf8"));
  assert.deepEqual(associations(document), [oldWorkspace]);
});

test("Firebaseでwell-knownをリライトし、ドットファイル除外を維持する", () => {
  for (const hosting of config.hosting) {
    assert.ok(hosting.ignore.includes("**/.*"));
    // Firebaseが自動生成する空のassetlinks.jsonで上書きされないことを保証します。
    assert.equal(hosting.appAssociation, "NONE");
    assert.deepEqual(hosting.rewrites[0], {
      source: "/.well-known/assetlinks.json",
      destination: "/assetlinks.json",
    });
    const header = hosting.headers.find((item) => item.source === "/.well-known/assetlinks.json");
    assert.ok(header);
    assert.ok(header.headers.some((entry) =>
      entry.key === "Content-Type" && entry.value.startsWith("application/json")));
  }
});

test("Pagesは302リダイレクトせずに200でJSONを配信する", async () => {
  for (const app of ["public-web", "workspace-web"]) {
    const file = new URL(`../../apps/${app}/public/_redirects`, import.meta.url);
    const redirects = await readFile(file, "utf8");
    assert.ok(redirects.split("\n").some((line) =>
      line.trim() === "/.well-known/assetlinks.json /assetlinks.json 200"));
  }
});
