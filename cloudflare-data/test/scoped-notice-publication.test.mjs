import { hydrateDomainCandidate } from "../legacy/publication-candidate-storage.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { stageNoticePublication } from "../legacy/scoped-notice-publication.mjs";
import { readPublicationHead } from "../legacy/publication-store.mjs";

const admin = { uid: "super", role: "super-admin" };
const headKey = "preview/publications/current.json";
const baseKey = "preview/publications/candidates/base.json";
const assetPath = "/data/tournaments/2026-11/sample.json";
const notice = { "notice-id": "notice-old", "published-on": "2026-11-20", title: "元記事", url: "",
  "created-at": "2026-11-01T00:00:00Z", "updated-at": "2026-11-20T00:00:00Z" };
const input = { "expected-revision": 1, "notice-id": "notice-new",
  notice: { "published-on": "2026-11-25", title: "新記事", url: "https://example.com" } };

// R2のETag条件を再現し、既存候補と静的ファイルの変更範囲を検証します。
function setup() {
  const files = {
    "/data/players.json": '{"players":[]}', "/data/parts.json": '{"parts":[]}',
    "/data/notices.json": JSON.stringify({ version: 1, notices: [notice] }),
    "/data/rating-state.json": '{"players":{"p1":{"rating":1501}}}',
    "/data/statistics.json": '{"tournaments":[]}',
    "/data/tournaments/index.json": JSON.stringify({ "publish-revision": 1, tournaments: [
      { "tournament-id": "sample", "held-on": "2026-11-20", "asset-path": assetPath },
    ] }),
    [assetPath]: JSON.stringify({ "tournament-id": "sample", "held-on": "2026-11-20", "private-data": "unchanged" }),
  };
  const base = { revision: 1, files, "snapshot-ids": ["original-id"],
    "calculation-players": [{ "management-id": "p1" }], "rating-replay-history": { version: 1, checkpoints: [], resets: [] } };
  const objects = new Map([[headKey, { revision: 1, status: "published", "published-revision": 1, "candidate-key": baseKey }],
    [baseKey, base]]);
  const bucket = {
    async get(key) {
      if (!objects.has(key)) return null;
      const value = JSON.stringify(objects.get(key));
      return { etag: value, async json() { return JSON.parse(value); }, async text() { return value; } };
    },
    async put(key, value, options) {
      if (options?.onlyIf?.etagMatches && JSON.stringify(objects.get(key)) !== options.onlyIf.etagMatches) return null;
      objects.set(key, JSON.parse(value));
      return {};
    },
  };
  return { bucket, objects, base };
}
test("新記事だけを確定し、他の公開ファイルと計算履歴を保持する", async () => {
  const { bucket, objects, base } = setup();
  const result = await stageNoticePublication(bucket, admin, input);
  const candidate = await hydrateDomainCandidate(bucket, objects.get(result["candidate-key"]));
  assert.equal(result.revision, 2);
  assert.equal(result.status, "staged");
  assert.equal((await readPublicationHead(bucket)).record["published-revision"], 1);
  const changed = Object.keys(base.files).filter(path => base.files[path] !== candidate.files[path]);
  assert.deepEqual(changed.sort(), ["/data/notices.json", "/data/tournaments/index.json"]);
  assert.deepEqual(candidate["rating-replay-history"], base["rating-replay-history"]);
  assert.deepEqual(candidate["calculation-players"], base["calculation-players"]);
  assert.deepEqual(candidate["snapshot-ids"], base["snapshot-ids"]);
  assert.deepEqual(JSON.parse(candidate.files["/data/notices.json"]).notices.map(item => item["notice-id"]), ["notice-new", "notice-old"]);
  assert.equal(JSON.parse(base.files["/data/notices.json"]).notices.length, 1);
  await assert.rejects(() => stageNoticePublication(bucket, admin, { ...input, "expected-revision": 2 }), { name: "PublicationConflictError" });
});
test("修正は作成日時を保ち、削除は指定記事だけに限定する", async () => {
  const edited = setup();
  const result = await stageNoticePublication(edited.bucket, admin, { ...input, "notice-id": notice["notice-id"] });
  const [entry] = JSON.parse((await hydrateDomainCandidate(edited.bucket, edited.objects.get(result["candidate-key"]))).files["/data/notices.json"]).notices;
  assert.equal(entry.title, "新記事");
  assert.equal(entry["created-at"], notice["created-at"]);
  const removed = setup();
  const deletion = await stageNoticePublication(removed.bucket, admin, { ...input, "notice-id": notice["notice-id"], notice: null });
  assert.deepEqual(JSON.parse((await hydrateDomainCandidate(removed.bucket, removed.objects.get(deletion["candidate-key"]))).files["/data/notices.json"]).notices, []);
});
test("権限・古い基準・未配信・不正本文を拒否しheadを変更しない", async () => {
  const { bucket, objects } = setup();
  await assert.rejects(() => stageNoticePublication(bucket, { uid: "other", role: "admin" }, input), { status: 403 });
  await assert.rejects(() => stageNoticePublication(bucket, admin, { ...input, "expected-revision": 2 }), { name: "PublicationConflictError" });
  await assert.rejects(() => stageNoticePublication(bucket, admin, { ...input, notice: { ...input.notice, url: "javascript:alert(1)" } }), { status: 400 });
  await assert.rejects(() => stageNoticePublication(bucket, admin, { ...input, notice: { ...input.notice, "published-on": "2026-02-30" } }), { status: 400 });
  await assert.rejects(() => stageNoticePublication(bucket, admin, { ...input, notice: { ...input.notice, password: "not-allowed" } }), { status: 400 });
  assert.equal(objects.size, 2);
  assert.equal((await readPublicationHead(bucket)).revision, 1);
  objects.get(headKey).status = "staged";
  await assert.rejects(() => stageNoticePublication(bucket, admin, input), { name: "PublicationConflictError" });
});
