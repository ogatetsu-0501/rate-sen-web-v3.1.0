import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadScopedPublicationInput } from "../legacy/scoped-publication.mjs";

const fixture = JSON.parse(await readFile(new URL("../fixtures/sample-snapshot.json", import.meta.url), "utf8"));
const candidateKey = "preview/publications/candidates/base.json";
const proposalId = "00000000-0000-4000-8000-000000000003";
const proposalKey = "preview/tournament-proposals/" + proposalId + ".json";
const currentKey = "preview/publications/current.json";
const ids = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
const admin = { uid: "owner", role: "admin" };

// 確定済みの2大会と片方の変更申請を用意します。
function setup() {
  const originals = ids.map((id, index) => {
    const snapshot = structuredClone(fixture);
    Object.assign(snapshot.tournament, {
      "tournament-id": "event-" + index,
      "owner-uid": index ? "other" : "owner",
      "created-by-uid": index ? "other" : "owner",
      "created-at": "2026-11-01T00:00:00Z",
      "manager-uids": [],
    });
    return snapshot;
  });
  const files = {
    "/data/players.json": JSON.stringify({ players: [{ "player-id": "0001" }] }),
    "/data/parts.json": JSON.stringify({ parts: [] }),
    "/data/notices.json": JSON.stringify({ notices: [] }),
    "/data/statistics.json": JSON.stringify(fixture.statistics),
  };
  const tournaments = originals.map(({ tournament }) => {
    const path = "/data/tournaments/2026-11/" + tournament["tournament-id"] + ".json";
    files[path] = JSON.stringify(tournament);
    return { "tournament-id": tournament["tournament-id"], "asset-path": path };
  });
  files["/data/tournaments/index.json"] = JSON.stringify({ "publish-revision": 1, tournaments });
  const proposal = {
    id: proposalId, "submitted-by-uid": admin.uid,
    "submitted-at": "2026-11-24T00:00:00Z", "expected-revision": 1,
    "expected-tournament-revision": 1,
    tournament: { ...originals[0].tournament, revision: 2, "tournament-name": "更新後", "owner-uid": "fake", "created-at": "fake" },
    matches: originals[0].matches,
    masters: { players: { players: [] } },
  };
  const values = new Map([
    [currentKey, { revision: 1, status: "published", "published-revision": 1, "candidate-key": candidateKey }],
    [candidateKey, { revision: 1, files, "snapshot-ids": ids }],
    [proposalKey, proposal],
    ...ids.map((id, index) => ["preview/snapshots/" + id + ".json", { snapshot: originals[index] }]),
  ]);
  const bucket = { async get(key) {
    if (!values.has(key)) return null;
    return { etag: "test", async json() { return structuredClone(values.get(key)); } };
  } };
  return { bucket, values, originals, proposal };
}

test("担当大会のみ置換し、他大会・所有者・作成日時・マスターを維持する", async () => {
  const { bucket, originals } = setup();
  const result = await loadScopedPublicationInput(bucket, admin, proposalId);
  const updated = result.bundles.find(bundle => bundle.tournament["tournament-id"] === "event-0");
  const unchanged = result.bundles.find(bundle => bundle.tournament["tournament-id"] === "event-1");
  assert.equal(updated.tournament["tournament-name"], "更新後");
  assert.equal(updated.tournament["owner-uid"], "owner");
  assert.equal(updated.tournament["created-at"], originals[0].tournament["created-at"]);
  assert.deepEqual(unchanged, { tournament: originals[1].tournament, matches: originals[1].matches });
  assert.deepEqual(result.masters.players.players, [{ "player-id": "0001" }]);
});

test("他人の申請と権限移管後の申請を拒否する", async () => {
  const { bucket, proposal } = setup();
  await assert.rejects(() => loadScopedPublicationInput(bucket, { uid: "other", role: "admin" }, proposalId), { status: 403 });
  proposal.tournament["tournament-id"] = "event-1";
  await assert.rejects(() => loadScopedPublicationInput(bucket, admin, proposalId), { status: 403 });
});

test("未配信候補と古い申請を拒否する", async () => {
  const { bucket, values, proposal } = setup();
  values.get(currentKey).status = "staged";
  await assert.rejects(() => loadScopedPublicationInput(bucket, admin, proposalId), { name: "PublicationConflictError" });
  values.get(currentKey).status = "published";
  proposal["expected-revision"] = 0;
  await assert.rejects(() => loadScopedPublicationInput(bucket, admin, proposalId), { name: "PublicationConflictError" });
});

test("原本の欠落を新規大会として扱わない", async () => {
  const { bucket, values } = setup();
  values.delete("preview/snapshots/" + ids[1] + ".json");
  await assert.rejects(() => loadScopedPublicationInput(bucket, admin, proposalId), { status: 503 });
});

test("計算入力には検証済み履歴と確定選手属性が必要", async () => {
  const { bucket, values, originals } = setup();
  const options = { requireCalculationBase: true };
  await assert.rejects(() => loadScopedPublicationInput(bucket, admin, proposalId, options), { status: 503 });
  const candidate = values.get(candidateKey);
  candidate["rating-replay-history"] = {
    version: 1, resets: [],
    checkpoints: originals.map(({ tournament, "rating-state": state }) => ({
      "event-key": JSON.stringify(["tournament", tournament["tournament-id"], tournament.revision, tournament["held-on"], tournament["created-at"]]),
      players: state.players,
    })),
  };
  candidate["calculation-players"] = ["0001", "0002"].map(id => ({
    "management-id": id, "created-at": "2026-11-01T00:00:00Z", "is-rating-participant": true,
  }));
  // 公開選手に存在しない計算属性は許可しません。
  await assert.rejects(() => loadScopedPublicationInput(bucket, admin, proposalId, options), { status: 503 });
  candidate.files["/data/players.json"] = JSON.stringify({ players: [{ "player-id": "0001" }, { "player-id": "0002" }] });
  const input = await loadScopedPublicationInput(bucket, admin, proposalId, options);
  assert.deepEqual(input["rating-replay-history"], candidate["rating-replay-history"]);
  assert.deepEqual(input["calculation-players"], candidate["calculation-players"]);
  assert.equal(input.bundles.find(bundle => bundle.tournament["tournament-id"] === "event-0").tournament.revision, 2);
  // 端末から未確定選手を勝手に追加することはできません。
  values.get(proposalKey).tournament["participant-ids"].push("unknown");
  await assert.rejects(() => loadScopedPublicationInput(bucket, admin, proposalId, options), { status: 400 });
});
