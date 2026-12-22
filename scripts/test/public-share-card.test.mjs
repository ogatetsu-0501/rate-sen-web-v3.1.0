import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("公開サイトの共有カードは現行Pagesのトップと配信画像を参照する", async () => {
  const root = new URL("../../apps/public-web/", import.meta.url);
  const html = await readFile(new URL("index.html", root), "utf8");
  assert.match(html, /property="og:url"\s+content="https:\/\/beyrate\.pages\.dev\/"/);
  assert.match(html, /property="og:image"\s+content="https:\/\/beyrate\.pages\.dev\/ogp\.png"/);
  assert.match(html, /name="twitter:image"\s+content="https:\/\/beyrate\.pages\.dev\/ogp\.png"/);
  assert.doesNotMatch(html, /beyrate-prod\.web\.app/);
  const image = await readFile(new URL("public/ogp.png", root));
  assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
});
