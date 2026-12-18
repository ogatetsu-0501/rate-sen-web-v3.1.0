import assert from "node:assert/strict";
import { test } from "node:test";

import { updateNoticeDocument } from "../notices/notice-update.mjs";

const id = "demo";
const timestamp = "2026-12-14T00:00:00.000Z";
const clean = { "published-on": "2024-02-29", title: "合成のお知らせ", url: "https://fixture.invalid/" };
const linkPrefix = "https://fixture.invalid/";
const maxTitle = "お".repeat(20_000);
const maxLink = linkPrefix + "a".repeat(4_000 - linkPrefix.length);
const previous = { notices: [{ ...clean, "notice-id": id, "created-at": "old", "updated-at": "old" }] };

test("うるう日の更新・最大の表題とリンクは前後空白を除き、作成時刻を保つ", () => {
  const before = structuredClone(previous);
  const result = updateNoticeDocument(previous, id, { ...clean, title: " " + maxTitle + " ", url: " " + maxLink + " " }, timestamp);
  assert.deepEqual(result, {
    version: 1, "generated-at": timestamp,
    notices: [{ "notice-id": id, "published-on": clean["published-on"], title: maxTitle, url: maxLink,
      "created-at": "old", "updated-at": timestamp }],
  });
  assert.deepEqual(previous, before);
});

for (const [label, overrides] of [
  ["うるう年でない2月29日", { "published-on": "2023-02-29" }],
  ["表題が空欄", { title: " " }],
  ["表題が最大長+1", { title: maxTitle + "お" }],
  ["リンクが最大長+1", { url: maxLink + "a" }],
]) {
  test(label + "は入力値の既存エラーになる", () => {
    assert.throws(() => updateNoticeDocument(previous, id, { ...clean, ...overrides }, timestamp),
      { message: "掲載日・本文・リンクを確認してください。", status: 400 });
  });
}

test("リンクなしを許容し、形式不正は長さのエラーと分け、削除は従来どおり一覧から外す", () => {
  assert.equal(updateNoticeDocument(previous, id, { ...clean, url: " " }, timestamp).notices[0].url, "");
  assert.throws(() => updateNoticeDocument(previous, id, { ...clean, url: "リンクではない" }, timestamp),
    { message: "お知らせのリンクが不正です。", status: 400 });
  assert.deepEqual(updateNoticeDocument(previous, id, null, timestamp).notices, []);
});
