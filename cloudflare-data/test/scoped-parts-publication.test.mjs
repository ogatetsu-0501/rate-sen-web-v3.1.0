import test from "node:test";
import assert from "node:assert/strict";
import { stagePartAdditions } from "../legacy/scoped-parts-publication.mjs";
import { hydrateDomainCandidate } from "../legacy/publication-candidate-storage.mjs";
import { stagePublication } from "../legacy/publication-store.mjs";

const HEAD = "preview/publications/current.json";
const SNAPSHOT_ID = "00000000-0000-4000-8000-000000000001";
const ASSET_PATH = "/data/tournaments/2026-11/sample.json";
const admin = { uid: "super", role: "super-admin" };
const addition = { "type-id": "Bl", name: "新ブレード" };

async function setup(usedParts = []) {
  const objects = new Map();
  const bucket = {
    async get(key) {
      const value = objects.get(key);
      return value ? { etag: value, async json() { return JSON.parse(value); }, async text() { return value; } } : null;
    },
    async put(key, value, options) {
      if (options?.onlyIf?.etagMatches && objects.get(key) !== options.onlyIf.etagMatches) return null;
      if (options?.onlyIf?.etagDoesNotMatch === "*" && objects.has(key)) return null;
      objects.set(key, value);
      return {};
    },
  };
  const files = {
    "/data/players.json": '{"players":[]}',
    "/data/parts.json": JSON.stringify({ version: 1,
      categories: [{ "type-id": "Bl", name: "ブレード", "sort-order": 6, enabled: true, "next-part-number": 4 }],
      parts: [{ "part-id": "Bl-0001", "type-id": "Bl", "part-name-id": "0001", name: "既存", enabled: true }],
    }),
    "/data/notices.json": '{"notices":[]}',
    "/data/rating-state.json": '{"players":{}}',
    "/data/statistics.json": '{"tournaments":[]}',
    "/data/tournaments/index.json": JSON.stringify({ "publish-revision": 1, tournaments: [
      { "tournament-id": "sample", "held-on": "2026-11-20", "asset-path": ASSET_PATH },
    ] }),
    [ASSET_PATH]: JSON.stringify({ "tournament-id": "sample", "held-on": "2026-11-20" }),
  };
  await bucket.put("preview/snapshots/" + SNAPSHOT_ID + ".json", JSON.stringify({
    snapshot: { tournament: { "bey-entries": { "0001": [{ parts: usedParts }] } } },
  }));
  const staged = await stagePublication(bucket, 0, files, [SNAPSHOT_ID], {
    "calculation-players": [], "rating-replay-history": { version: 1, checkpoints: [], resets: [] },
  });
  const head = JSON.parse(objects.get(HEAD));
  await bucket.put(HEAD, JSON.stringify({ ...head, status: "published", "published-revision": 1 }));
  return { bucket, objects, files, original: JSON.parse(objects.get(staged["candidate-key"])) };
}

test("既存種類へのパーツ追加は採番を維持し、パーツ系統だけ書き換える", async () => {
  const { bucket, objects, files, original } = await setup();
  const result = await stagePartAdditions(bucket, admin, { "expected-revision": 1, additions: [addition] });
  const raw = JSON.parse(objects.get(result["candidate-key"]));
  const candidate = await hydrateDomainCandidate(bucket, raw);
  const parts = JSON.parse(candidate.files["/data/parts.json"]);
  assert.deepEqual(parts.parts[1], { "part-id": "Bl-0004", "type-id": "Bl", "part-name-id": "0004", name: addition.name, enabled: true });
  assert.equal(parts.categories[0]["next-part-number"], 5);
  assert.deepEqual(parts.parts[0], JSON.parse(files["/data/parts.json"]).parts[0]);
  for (const domain of ["tournament-rating", "players", "notices"]) {
    assert.equal(raw["domain-references"][domain], original["domain-references"][domain]);
  }
  assert.notEqual(raw["domain-references"].parts, original["domain-references"].parts);
  assert.deepEqual(raw["snapshot-ids"], original["snapshot-ids"]);
  assert.deepEqual(raw["rating-replay-history"], original["rating-replay-history"]);
  assert.deepEqual(raw["domain-revisions"], { "tournament-rating": 1, players: 1, parts: 2, notices: 1 });
  assert.equal(raw["parts-calculation-revision"], 1);
  assert.equal(JSON.parse(objects.get(HEAD))["parts-calculation-revision"], 1);
});

test("既存大会で使われた未登録IDは統計更新なしで追加しない", async () => {
  const { bucket, objects } = await setup(["Bl-0004"]);
  await assert.rejects(() => stagePartAdditions(bucket, admin, { "expected-revision": 1, additions: [addition] }), { status: 409 });
  const head = JSON.parse(objects.get(HEAD));
  assert.equal(head.revision, 1);
  assert.deepEqual(head["domain-locks"], {});
});

test("権限・旧基準・重複名・既存項目変更・未知種類を拒否する", async () => {
  const { bucket, objects } = await setup();
  const input = { "expected-revision": 1, additions: [addition] };
  await assert.rejects(() => stagePartAdditions(bucket, { uid: "other", role: "admin" }, input), { status: 403 });
  await assert.rejects(() => stagePartAdditions(bucket, admin, { ...input, "expected-revision": 2 }), { name: "PublicationConflictError" });
  for (const additions of [[{ ...addition, name: "既存" }], [{ ...addition, "type-id": "unknown" }],
    [{ ...addition, "part-id": "Bl-0001" }], [addition, addition]]) {
    await assert.rejects(() => stagePartAdditions(bucket, admin, { ...input, additions }), { status: 400 });
  }
  const head = JSON.parse(objects.get(HEAD));
  assert.equal(head.revision, 1);
  assert.deepEqual(head["domain-locks"], {});
});

test("下書きトークンの再送でパーツを二重追加せず、他人の記録は返さない", async () => {
  const { bucket, objects } = await setup();
  const token = "00000000-0000-4000-8000-000000000099";
  const input = { "expected-revision": 1, additions: [addition], "draft-token": token };
  const first = await stagePartAdditions(bucket, admin, input);
  const count = objects.size;
  assert.deepEqual(await stagePartAdditions(bucket, admin, input), { revision: 2, status: "staged", "published-revision": 1 });
  assert.equal(objects.size, count);
  await assert.rejects(() => stagePartAdditions(bucket, { uid: "another", role: "super-admin" }, input), { name: "PublicationConflictError" });
  const current = JSON.parse(objects.get(HEAD));
  assert.equal(current["draft-token"], token);
  assert.equal(current["draft-target-id"], "master");

  // 別の系統の公開後も本人の配信記録を利用できます。
  const next = { ...current, revision: 3, status: "published", "published-revision": 3,
    "scoped-publisher-uid": "another", "draft-token": "other",
    "published-draft-receipts": { [admin.uid]: { revision: first.revision, "draft-token": token, "draft-target-id": "master" } } };
  await bucket.put(HEAD, JSON.stringify(next));
  assert.deepEqual(await stagePartAdditions(bucket, admin, input), { revision: 2, status: "published", "published-revision": 2 });
  assert.equal(objects.size, count);
  await assert.rejects(() => stagePartAdditions(bucket, admin, { ...input, "draft-token": "invalid" }), { status: 400 });
});
