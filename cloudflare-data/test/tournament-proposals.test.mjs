import test from "node:test";
import assert from "node:assert/strict";
import { saveTournamentProposal, readTournamentProposal } from "../legacy/tournament-proposals.mjs";

const snapshotId = "00000000-0000-4000-8000-000000000001";
const candidateKey = "preview/publications/candidates/test.json";
const tournament = {
  "tournament-id": "sample", "tournament-name": "大会", "held-on": "2026-11-20",
  "participant-ids": ["0001", "0002"], "finalized-at": "2026-11-20T00:00:00Z",
  "created-by-uid": "creator", "owner-uid": "owner", "manager-uids": ["co-host"], revision: 2,
};
const assetPath = "/data/tournaments/2026-11/sample.json";

// 確定済み候補と原本だけを模擬し、クラウドには接続しません。
function createBucket() {
  const values = new Map([
    ["preview/publications/current.json", { revision: 4, "candidate-key": candidateKey }],
    [candidateKey, { "snapshot-ids": [snapshotId], files: {
      "/data/tournaments/index.json": JSON.stringify({ tournaments: [{ "tournament-id": "sample", "asset-path": assetPath }] }),
      [assetPath]: JSON.stringify({ revision: 2 }),
    } }],
    ["preview/snapshots/" + snapshotId + ".json", { snapshot: { tournament } }],
  ]);
  return {
    values,
    async get(key) {
      if (!values.has(key)) return null;
      return { etag: "test-etag", async json() { return structuredClone(values.get(key)); } };
    },
    async put(key, body) { values.set(key, JSON.parse(body)); return {}; },
  };
}

function proposal() {
  return {
    "expected-revision": 4, "expected-tournament-revision": 2,
    tournament: { ...tournament, "owner-uid": "attacker", "manager-uids": ["attacker"] },
    matches: [],
  };
}

test("主担当・共同管理者の申請は保存されるが所有者は変更されない", async () => {
  for (const uid of ["owner", "co-host"]) {
    const bucket = createBucket();
    const admin = { uid, role: "admin" };
    const result = await saveTournamentProposal(bucket, admin, proposal());
    const record = await readTournamentProposal(bucket, admin, result.id);
    assert.equal(record.tournament["owner-uid"], "owner");
    assert.deepEqual(record.tournament["manager-uids"], ["co-host"]);
    assert.equal(record.tournament.revision, 3);
    assert.deepEqual(record["calculation-domain-revisions"], { "tournament-rating": 4, players: 4, parts: 4 });
    assert.equal(bucket.values.get("preview/publications/current.json").revision, 4);
  }
});

test("他人および移管済みの元作成者は編集できない", async () => {
  for (const uid of ["attacker", "creator"]) {
    const bucket = createBucket();
    await assert.rejects(() => saveTournamentProposal(bucket, { uid, role: "admin" }, proposal()), { status: 403 });
    assert.equal(bucket.values.size, 3);
  }
});

test("古い全体・大会リビジョンを拒否する", async () => {
  const bucket = createBucket();
  const admin = { uid: "owner", role: "admin" };
  for (const field of ["expected-revision", "expected-tournament-revision"]) {
    const input = proposal();
    input[field] -= 1;
    await assert.rejects(() => saveTournamentProposal(bucket, admin, input), { name: "PublicationConflictError" });
  }
});

test("新規大会は認証済みUIDを所有者にする", async () => {
  const bucket = createBucket();
  const admin = { uid: "new-owner", role: "admin" };
  const input = proposal();
  input.tournament["tournament-id"] = "new-tournament";
  input["expected-tournament-revision"] = 0;
  const result = await saveTournamentProposal(bucket, admin, input);
  const record = await readTournamentProposal(bucket, admin, result.id);
  assert.equal(record.tournament["owner-uid"], admin.uid);
  assert.equal(record.tournament["created-by-uid"], admin.uid);
  assert.deepEqual(record.tournament["manager-uids"], []);
  assert.equal(record.tournament.revision, 1);
  await assert.rejects(() => readTournamentProposal(bucket, { uid: "other", role: "admin" }, result.id), { status: 403 });
});

test("確定済み大会の原本が欠落した場合は新規扱いにしない", async () => {
  const bucket = createBucket();
  bucket.values.delete("preview/snapshots/" + snapshotId + ".json");
  await assert.rejects(() => saveTournamentProposal(bucket, { uid: "owner", role: "admin" }, proposal()), { status: 503 });
});
