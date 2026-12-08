import { hydrateDomainCandidate } from "../legacy/publication-candidate-storage.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { appendFile, readFile } from "node:fs/promises";
import { loadScopedPublicationInput } from "../legacy/scoped-publication.mjs";
import { stageTournamentPublication } from "../legacy/scoped-tournament-publication.mjs";
import { stagePlayerDisplayPublication, stagePlayerAddition, loadCommittedPlayer } from "../legacy/scoped-player-publication.mjs";
import { stagePartAdditions } from "../legacy/scoped-parts-publication.mjs";
import { saveTournamentProposal, readTournamentProposal } from "../legacy/tournament-proposals.mjs";
import { stagePublication } from "../legacy/publication-store.mjs";
import { reservePublication } from "../legacy/publication-reservation.mjs";
import { snapshotCatalogEntry } from "../tournaments/snapshot-catalog.mjs";
import { migrateTournamentSnapshots } from "../legacy/migrate-tournament-snapshots.mjs";
import { collectTournamentStatisticsInput } from "../../packages/shared/src/statistics-input.mjs";
import { stageNoticePublication } from "../legacy/scoped-notice-publication.mjs";
import { buildTournamentAsset } from "../storage/build-public-files.mjs";
import { ratingHistoryEventKeys } from "../rating/rating-history-validation.mjs";

const fixture = JSON.parse(await readFile(new URL("../fixtures/sample-snapshot.json", import.meta.url), "utf8"));
const currentKey = "preview/publications/current.json";
const candidateKey = "preview/publications/candidates/base.json";
const proposalId = "00000000-0000-4000-8000-000000000004";
const proposalKey = "preview/tournament-proposals/" + proposalId + ".json";
const admin = { uid: "owner", role: "admin" };
const keyDocument = { "active-key-id": "test", keys: { test: Buffer.alloc(32, 1).toString("base64") } };
const loadKey = async () => keyDocument;

// 独立した3大会を用意し、中央の大会を通常管理者が修正します。
function setup(tournamentCount = 3, targetIndex = 1) {
  const originals = Array.from({ length: tournamentCount }, (_, index) => {
    const snapshot = structuredClone(fixture);
    Object.assign(snapshot.tournament, {
      "tournament-id": "event-" + index, "held-on": new Date(Date.UTC(2026, 10, 20 + index)).toISOString().slice(0, 10),
      "created-at": "2026-11-01T00:00:00Z", "owner-uid": index === targetIndex ? admin.uid : "other",
      "public-ratings": [{ "player-id": "0001", rating: 1510 + index, "rating-change": 10 }],
    });
    snapshot["rating-changes-by-match"] = { "m-1": { "0001": 10 } };
    return snapshot;
  });
  const ids = originals.map((_, i) => "00000000-0000-4000-8000-" + String(i + 1).padStart(12, "0"));
  const players = ["0001", "0002"].map(id => ({
    "management-id": id, "created-at": "2026-11-01T00:00:00Z", "is-rating-participant": id === "0001",
  }));
  const files = {
    "/data/players.json": JSON.stringify({ players: players.map(player => ({ "player-id": player["management-id"] })) }),
    "/data/parts.json": '{"parts":[]}', "/data/notices.json": '{"notices":[]}',
    "/data/rating-state.json": JSON.stringify(fixture["rating-state"]),
    "/data/statistics.json": JSON.stringify(fixture.statistics),
  };
  const tournaments = originals.map(({ tournament }) => {
    const path = "/data/tournaments/" + tournament["held-on"].slice(0, 7) + "/" + tournament["tournament-id"] + ".json";
    files[path] = JSON.stringify(tournament);
    return { "tournament-id": tournament["tournament-id"], "held-on": tournament["held-on"], "asset-path": path };
  });
  files["/data/tournaments/index.json"] = JSON.stringify({ "publish-revision": 1, tournaments });
  const history = { version: 1, resets: [], checkpoints: ratingHistoryEventKeys(originals, []).map((key, i) => ({
    "event-key": key, players: structuredClone(originals[i]["rating-state"].players),
  })) };
  const base = { revision: 1, files, "snapshot-ids": ids, "calculation-players": players, "rating-replay-history": history };
  const proposal = {
    id: proposalId, "submitted-by-uid": admin.uid, "submitted-at": "2026-11-25T00:00:00Z",
    "expected-revision": 1, "expected-tournament-revision": 1,
    tournament: { ...originals[targetIndex].tournament, revision: 2, "tournament-name": "修正済み" },
    matches: originals[targetIndex].matches,
  };
  const objects = new Map([[currentKey, { revision: 1, status: "published", "published-revision": 1, "candidate-key": candidateKey }],
    [candidateKey, base], [proposalKey, proposal],
    ...ids.map((id, i) => ["preview/snapshots/" + id + ".json", { snapshot: originals[i] }])]);
  // モックR2の操作数・UTF-8サイズを記録し、実サービスには接続しません。
  const metrics = { gets: 0, puts: 0, snapshotGets: 0, snapshotPuts: 0, readBytes: 0, writeBytes: 0 };
  const bucket = {
    async get(key) {
      metrics.gets++;
      if (key.startsWith("preview/snapshots/")) metrics.snapshotGets++;
      if (!objects.has(key)) return null;
      const value = JSON.stringify(objects.get(key));
      metrics.readBytes += Buffer.byteLength(value);
      return { etag: value, async json() { return JSON.parse(value); }, async text() { return value; } };
    },
    async put(key, value, options) {
      if (options?.onlyIf?.etagMatches && JSON.stringify(objects.get(key)) !== options.onlyIf.etagMatches) return null;
      metrics.puts++;
      if (key.startsWith("preview/snapshots/")) metrics.snapshotPuts++;
      metrics.writeBytes += Buffer.byteLength(value);
      objects.set(key, JSON.parse(value));
      return {};
    },
  };
  return { bucket, objects, base, originals, proposal, metrics };
}

async function inputFor(bucket, recoveryReservationToken) {
  const scope = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true, recoveryReservationToken });
  const states = structuredClone(fixture["rating-state"].players);
  states["0001"].rating = 1888.123456789;
  return {
    "expected-revision": scope.revision,
    "rating-updates": scope["recalculated-tournament-ids"].map(id => ({
      "tournament-id": id,
      "public-ratings": [{ "player-id": "0001", rating: 1888.123456789, "rating-change": 377 }],
      "rating-changes-by-match": { "m-1": { "0001": 377 } },
    })),
    checkpoints: scope["checkpoint-event-keys"].map(key => ({ "event-key": key, players: states })),
    "rating-state": { version: 1, players: states },
    statistics: fixture.statistics,
  };
}

test("通常管理者の計算値をそのまま確定し先頭大会と他大会原本を保持する", async () => {
  const { bucket, objects, base, originals } = setup();
  const input = await inputFor(bucket);
  assert.deepEqual(input["rating-updates"].map(update => update["tournament-id"]), ["event-1", "event-2"]);
  const result = await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  assert.deepEqual(result, { revision: 2, status: "staged", "published-revision": 1 });
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  assert.equal(next["snapshot-ids"][0], base["snapshot-ids"][0]);
  assert.deepEqual(next["rating-replay-history"].checkpoints[0], base["rating-replay-history"].checkpoints[0]);
  for (const path of ["/data/players.json", "/data/parts.json", "/data/notices.json", "/data/tournaments/2026-11/event-0.json"]) {
    assert.equal(next.files[path], base.files[path]);
  }
  const later = objects.get("preview/snapshots/" + next["snapshot-ids"][2] + ".json").snapshot;
  assert.deepEqual(later.matches, originals[2].matches);
  assert.equal(later.version, 2);
  assert.equal(Object.hasOwn(later, "rating-state"), false);
  assert.equal(Object.hasOwn(later, "statistics"), false);
  assert.equal(later.tournament.revision, 1);
  assert.equal(later.tournament["owner-uid"], "other");
  assert.equal(later.tournament["public-ratings"][0].rating, 1888.123456789);
  assert.equal(JSON.parse(next.files["/data/rating-state.json"]).players["0001"].rating, 1888.123456789);
  assert.equal(JSON.parse(next.files["/data/rating-state.json"]).players["0002"], undefined);
  assert.deepEqual(objects.get(candidateKey), base);
  assert.deepEqual(await stageTournamentPublication(bucket, admin, proposalId, input, loadKey), result);
});

test("開催日を前へ移動した場合は旧順との差分先頭から更新する", async () => {
  const { bucket, proposal } = setup();
  proposal.tournament["held-on"] = "2026-10-20";
  const input = await inputFor(bucket);
  assert.deepEqual(input["rating-updates"].map(update => update["tournament-id"]), ["event-1", "event-0", "event-2"]);
});

test("先頭大会への不正な差分、欠落、他人の申請は確定しない", async () => {
  const { bucket, objects } = setup();
  const input = await inputFor(bucket);
  const invalid = structuredClone(input);
  invalid["rating-updates"][0]["tournament-id"] = "event-0";
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, invalid, loadKey), { status: 400 });
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, { ...input, checkpoints: [] }, loadKey), { status: 400 });
  await assert.rejects(() => stageTournamentPublication(bucket, { uid: "other", role: "admin" }, proposalId, input, loadKey), { status: 403 });
  assert.equal(objects.get(currentKey).revision, 1);
});

test("新形式だけの更新を確定し、旧大会の原本は変更しない", async () => {
  const { bucket, objects, base } = setup();
  const input = await inputFor(bucket);
  const basis = {
    "0001": { "rating-before": 1500, "deviation-before": 100, "rating-after": 1510, "contribution-deviation": 90 },
    "0002": { "rating-before": 1500, "deviation-before": 100, "rating-after": 1490, "contribution-deviation": 90 },
  };
  for (const update of input["rating-updates"]) {
    delete update["rating-changes-by-match"];
    update["match-rating-basis"] = basis;
  }
  // 参加者の欠落は拒否します。数式の再計算は行いません。
  const invalid = structuredClone(input);
  delete invalid["rating-updates"][0]["match-rating-basis"]["0002"];
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, invalid, loadKey), { status: 400 });
  await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  assert.equal(next["snapshot-ids"][0], base["snapshot-ids"][0]);
  assert.equal(next.files["/data/tournaments/2026-11/event-0.json"], base.files["/data/tournaments/2026-11/event-0.json"]);
  for (const id of next["snapshot-ids"].slice(1)) {
    const { snapshot } = objects.get("preview/snapshots/" + id + ".json");
    assert.deepEqual(snapshot["match-rating-basis"], basis);
    assert.equal(Object.hasOwn(snapshot, "rating-changes-by-match"), false);
  }
});

test("端末生成済みの大会JSONだけをそのまま保存し、不一致の場合は候補を確定しない", async () => {
  const { bucket, objects, base } = setup();
  const input = await inputFor(bucket);
  const scope = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true });
  const prepared = new Map();
  for (const update of input["rating-updates"]) {
    const bundle = scope.bundles.find(item => item.tournament["tournament-id"] === update["tournament-id"]);
    const snapshot = { ...fixture, tournament: { ...bundle.tournament, "public-ratings": update["public-ratings"] },
      matches: bundle.matches, "rating-changes-by-match": update["rating-changes-by-match"] };
    const asset = await buildTournamentAsset(snapshot, keyDocument);
    update["prepared-asset"] = JSON.stringify(asset.data);
    prepared.set(asset.path, update["prepared-asset"]);
  }
  const invalid = structuredClone(input);
  const asset = JSON.parse(invalid["rating-updates"][1]["prepared-asset"]);
  asset["public-data"]["owner-uid"] = "private";
  invalid["rating-updates"][1]["prepared-asset"] = JSON.stringify(asset);
  const objectCount = objects.size;
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, invalid, loadKey), { status: 400 });
  assert.equal(objects.size, objectCount);
  assert.equal(objects.get(currentKey).revision, 1);
  await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  for (const [path, text] of prepared) assert.equal(next.files[path], text);
  assert.equal(next.files["/data/tournaments/2026-11/event-0.json"], base.files["/data/tournaments/2026-11/event-0.json"]);
});

/** お知らせ公開の完了を模擬し、計算済み大会の送信内容は変更しません。 */
test("お知らせの先行公開後も旧計算結果を最新候補へ合流できる", async () => {
  const { bucket, objects, proposal, base } = setup();
  proposal["calculation-domain-revisions"] = { "tournament-rating": 1, players: 1, parts: 1 };
  const input = await inputFor(bucket);
  const notice = await stageNoticePublication(bucket, { uid: "super", role: "super-admin" }, {
    "expected-revision": 1, "notice-id": "new-notice",
    notice: { "published-on": "2026-11-26", title: "先行公開", url: "" },
  });
  const staged = objects.get(currentKey);
  const noticeCandidate = await hydrateDomainCandidate(bucket, objects.get(notice["candidate-key"]));
  objects.set(currentKey, { ...staged, status: "published", "published-revision": 2,
    "published-candidate-key": notice["candidate-key"] });
  const nextScope = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true });
  assert.equal(nextScope.revision, 2);
  assert.deepEqual(nextScope["checkpoint-event-keys"], input.checkpoints.map(item => item["event-key"]));

  const result = await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  assert.deepEqual(result, { revision: 3, status: "staged", "published-revision": 2 });
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  assert.equal(next.files["/data/notices.json"], noticeCandidate.files["/data/notices.json"]);
  assert.equal(next["domain-references"].notices, noticeCandidate["domain-references"].notices);
  assert.equal(next.files["/data/tournaments/2026-11/event-0.json"], base.files["/data/tournaments/2026-11/event-0.json"]);
  assert.equal(JSON.parse(next.files["/data/rating-state.json"]).players["0001"].rating, 1888.123456789);
  assert.deepEqual(next["domain-revisions"], { "tournament-rating": 2, players: 1, parts: 1, notices: 2 });
  assert.deepEqual(await stageTournamentPublication(bucket, admin, proposalId, input, loadKey), result);
});

test("計算依存版が変わった場合や旧申請の基準が変わった場合は拒否する", async () => {
  for (const changed of ["tournament-rating", "players", "parts", "legacy"]) {
    const { bucket, objects, proposal } = setup();
    if (changed !== "legacy") {
      proposal["calculation-domain-revisions"] = { "tournament-rating": 1, players: 1, parts: 1 };
    }
    const input = await inputFor(bucket);
    const revisions = { "tournament-rating": 1, players: 1, parts: 1, notices: 1 };
    revisions[changed === "legacy" ? "notices" : changed] = 2;
    objects.set(currentKey, { ...objects.get(currentKey), revision: 2, "published-revision": 2, "domain-revisions": revisions });
    await assert.rejects(() => loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true }), { name: "PublicationConflictError" });
    await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, input, loadKey), { name: "PublicationConflictError" });
    assert.deepEqual(objects.get(currentKey)["domain-locks"] ?? {}, {});
  }
});

/** 申請前に登録済みのパーツだけを使う大会について、追加後も同じ計算値を確定します。 */
test("パーツの純粋追加が先行しても大会計算結果を再利用できる", async () => {
  const { bucket, objects, proposal, base } = setup();
  base.files["/data/parts.json"] = JSON.stringify({
    version: 1, categories: [{ "type-id": "Bl", name: "ブレード", "sort-order": 6, enabled: true, "next-part-number": 2 }],
    parts: [{ "part-id": "Bl-0001", "type-id": "Bl", "part-name-id": "0001", name: "既存", enabled: true }],
  });
  const submitted = await saveTournamentProposal(bucket, admin, {
    "expected-revision": 1, "expected-tournament-revision": 1,
    tournament: { ...proposal.tournament, "bey-entries": { "0001": [{ parts: ["Bl-0001"] }] } },
    matches: proposal.matches,
  });
  const saved = await readTournamentProposal(bucket, admin, submitted.id);
  assert.equal(saved["parts-calculation-revision"], 1);
  // 既存の計算結果フィクスチャに、新しい申請のイベントキーを反映します。
  const scope = await loadScopedPublicationInput(bucket, admin, submitted.id, { requireCalculationBase: true });
  const input = await inputFor(bucket);
  input.checkpoints.forEach((checkpoint, index) => { checkpoint["event-key"] = scope["checkpoint-event-keys"][index]; });

  const added = await stagePartAdditions(bucket, { uid: "super", role: "super-admin" }, {
    "expected-revision": 1, additions: [{ "type-id": "Bl", name: "新パーツ" }],
  });
  const staged = objects.get(currentKey);
  assert.equal(staged["parts-calculation-revision"], 1);
  assert.equal(staged["domain-revisions"].parts, 2);
  objects.set(currentKey, { ...staged, status: "published", "published-revision": 2 });
  const result = await stageTournamentPublication(bucket, admin, submitted.id, input, loadKey);
  assert.deepEqual(result, { revision: 3, status: "staged", "published-revision": 2 });
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  const previous = await hydrateDomainCandidate(bucket, objects.get(added["candidate-key"]));
  assert.equal(next.files["/data/parts.json"], previous.files["/data/parts.json"]);
  assert.equal(next["domain-references"].parts, previous["domain-references"].parts);
  assert.equal(JSON.parse(next.files["/data/rating-state.json"]).players["0001"].rating, 1888.123456789);
  assert.equal(next["parts-calculation-revision"], 1);
});

test("申請時に未登録のパーツを使用していた場合は追加後の旧計算を拒否する", async () => {
  const { bucket, objects, proposal, base } = setup();
  base.files["/data/parts.json"] = JSON.stringify({
    version: 1, categories: [{ "type-id": "Bl", name: "ブレード", "sort-order": 6, enabled: true }],
    parts: [],
  });
  const submitted = await saveTournamentProposal(bucket, admin, {
    "expected-revision": 1, "expected-tournament-revision": 1,
    tournament: { ...proposal.tournament, "bey-entries": { "0001": [{ parts: ["Bl-0001"] }] } },
    matches: proposal.matches,
  });
  const saved = await readTournamentProposal(bucket, admin, submitted.id);
  assert.equal(Object.hasOwn(saved, "parts-calculation-revision"), false);
  await stagePartAdditions(bucket, { uid: "super", role: "super-admin" }, {
    "expected-revision": 1, additions: [{ "type-id": "Bl", name: "新パーツ" }],
  });
  objects.set(currentKey, { ...objects.get(currentKey), status: "published", "published-revision": 2 });
  await assert.rejects(() => loadScopedPublicationInput(bucket, admin, submitted.id, { requireCalculationBase: true }), { name: "PublicationConflictError" });
});

test("通常のパーツ更新は計算版も進め、旧計算を拒否する", async () => {
  const { bucket, objects, proposal, base } = setup();
  proposal["calculation-domain-revisions"] = { "tournament-rating": 1, players: 1, parts: 1 };
  proposal["parts-calculation-revision"] = 1;
  const input = await inputFor(bucket);
  const files = { ...base.files, "/data/parts.json": '{"parts":[{"part-id":"Bl-0001","name":"変更"}]}' };
  files["/data/tournaments/index.json"] = JSON.stringify({
    ...JSON.parse(files["/data/tournaments/index.json"]), "publish-revision": 2,
  });
  await stagePublication(bucket, 1, files, base["snapshot-ids"], { "updated-domains": ["parts"] });
  const head = objects.get(currentKey);
  assert.equal(head["parts-calculation-revision"], 2);
  objects.set(currentKey, { ...head, status: "published", "published-revision": 2 });
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, input, loadKey), { name: "PublicationConflictError" });
});

/** Firestore確定済み属性のうち表示情報だけを変更します。 */
function displayPlayer() {
  return { "management-id": "0001", "created-by-uid": admin.uid, "player-name": "非公開の実名",
    "is-anonymous": true, "is-active": true, "is-rating-participant": true,
    "created-at": "2026-11-01T00:00:00Z", "login-id": "private-login", "firebase-uid": "private-uid" };
}

test("選手の表示更新を先行公開しても大会計算値と匿名設定を保持する", async () => {
  const { bucket, objects, proposal, base } = setup();
  const submitted = await saveTournamentProposal(bucket, admin, {
    "expected-revision": 1, "expected-tournament-revision": 1, tournament: proposal.tournament, matches: proposal.matches,
  });
  const input = await inputFor(bucket);
  const scope = await loadScopedPublicationInput(bucket, admin, submitted.id, { requireCalculationBase: true });
  input.checkpoints.forEach((checkpoint, index) => { checkpoint["event-key"] = scope["checkpoint-event-keys"][index]; });
  const result = await stagePlayerDisplayPublication(bucket, admin, { "expected-revision": 1, "player-id": "0001" }, async () => displayPlayer());
  const staged = objects.get(currentKey);
  assert.equal(staged["players-calculation-revision"], 1);
  assert.equal(staged["domain-revisions"].players, 2);
  const displayed = await hydrateDomainCandidate(bucket, objects.get(result["candidate-key"]));
  assert.deepEqual(JSON.parse(displayed.files["/data/players.json"]).players[0], {
    "player-id": "0001", "public-name": "ユーザー001", "is-active": true,
  });
  assert.equal(displayed.files["/data/statistics.json"], base.files["/data/statistics.json"]);
  assert.equal(displayed.files["/data/rating-state.json"], base.files["/data/rating-state.json"]);
  objects.set(currentKey, { ...staged, status: "published", "published-revision": 2 });
  const committed = await stageTournamentPublication(bucket, admin, submitted.id, input, loadKey);
  assert.equal(committed.revision, 3);
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  assert.equal(next.files["/data/players.json"], displayed.files["/data/players.json"]);
  assert.equal(next["domain-references"].players, displayed["domain-references"].players);
  assert.equal(JSON.parse(next.files["/data/rating-state.json"]).players["0001"].rating, 1888.123456789);
});

test("他人の選手、計算属性変更、新規選手、余分な入力を表示更新として受け付けない", async () => {
  const { bucket, objects } = setup();
  const input = { "expected-revision": 1, "player-id": "0001" };
  await assert.rejects(() => stagePlayerDisplayPublication(bucket, { uid: "other", role: "admin" }, input, async () => displayPlayer()), { status: 403 });
  await assert.rejects(() => stagePlayerDisplayPublication(bucket, admin, input, async () => ({ ...displayPlayer(), "is-rating-participant": false })), { status: 409 });
  await assert.rejects(() => stagePlayerDisplayPublication(bucket, admin, { ...input, "player-id": "0003" }, async () => displayPlayer()), { status: 409 });
  await assert.rejects(() => stagePlayerDisplayPublication(bucket, admin, { ...input, "public-name": "偽名" }, async () => displayPlayer()), { status: 400 });
  assert.equal(objects.get(currentKey).revision, 1);
  assert.deepEqual(objects.get(currentKey)["domain-locks"], {});
});

test("Firestore取得ではBearer認証を使用しログイン情報を返さない", async () => {
  const fields = Object.fromEntries(Object.entries(displayPlayer()).map(([key, value]) =>
    [key, typeof value === "boolean" ? { booleanValue: value } : { stringValue: value }]));
  const player = await loadCommittedPlayer("token", "project", "0001", async (url, options) => {
    assert.ok(new URL(url).pathname.endsWith("/documents/players/0001"));
    assert.equal(options.headers.authorization, "Bearer token");
    return Response.json({ fields });
  });
  assert.equal(player["created-by-uid"], admin.uid);
  assert.equal(Object.hasOwn(player, "login-id"), false);
  assert.equal(Object.hasOwn(player, "firebase-uid"), false);
});

test("計算開始後の未参加選手を初期値で追加し、大会の旧計算結果と合流する", async () => {
  const { bucket, objects, proposal, base } = setup();
  proposal["calculation-domain-revisions"] = { "tournament-rating": 1, players: 1, parts: 1 };
  proposal["players-calculation-revision"] = 1;
  const input = await inputFor(bucket);
  const added = await stagePlayerAddition(bucket, admin, { "expected-revision": 1, "player-id": "0003" },
    async () => ({ ...displayPlayer(), "management-id": "0003", "created-at": "2026-11-26T00:00:00Z" }));
  const staged = objects.get(currentKey);
  const addedCandidate = await hydrateDomainCandidate(bucket, objects.get(added["candidate-key"]));
  const initial = { rating: 1500, deviation: 350, volatility: 0.06 };
  assert.deepEqual(JSON.parse(addedCandidate.files["/data/rating-state.json"]).players["0003"], initial);
  assert.deepEqual(addedCandidate["rating-replay-history"], base["rating-replay-history"]);
  assert.deepEqual(addedCandidate["snapshot-ids"], base["snapshot-ids"]);
  assert.equal(staged["players-calculation-revision"], 1);
  assert.equal(staged["domain-revisions"]["tournament-rating"], 1);
  assert.equal(addedCandidate["player-added-revisions"]["0003"], 2);
  objects.set(currentKey, { ...staged, status: "published", "published-revision": 2 });

  // 既存選手の欠落と、計算開始後の選手への任意の数値の送信は拒否します。
  const missing = structuredClone(input);
  delete missing["rating-state"].players["0002"];
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, missing, loadKey), { status: 400 });
  const unexpected = structuredClone(input);
  unexpected["rating-state"].players["0003"] = { ...initial, rating: 3000 };
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, unexpected, loadKey), { status: 400 });

  const result = await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  assert.equal(result.revision, 3);
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  assert.equal(next.files["/data/players.json"], addedCandidate.files["/data/players.json"]);
  assert.deepEqual(JSON.parse(next.files["/data/rating-state.json"]).players["0003"], initial);
  assert.equal(JSON.parse(next.files["/data/rating-state.json"]).players["0001"].rating, 1888.123456789);
  assert.deepEqual(next["rating-replay-history"].checkpoints[0], base["rating-replay-history"].checkpoints[0]);
  assert.equal(next["player-added-revisions"]["0003"], 2);
});

test("未参加の非レート対象選手追加は公開レートJSONを変更しない", async () => {
  const { bucket, objects, base } = setup();
  const result = await stagePlayerAddition(bucket, admin, { "expected-revision": 1, "player-id": "0003" },
    async () => ({ ...displayPlayer(), "management-id": "0003", "is-rating-participant": false }));
  const next = await hydrateDomainCandidate(bucket, objects.get(result["candidate-key"]));
  assert.equal(next.files["/data/rating-state.json"], base.files["/data/rating-state.json"]);
  assert.equal(next["calculation-players"].length, 3);
  assert.equal(next["player-added-revisions"]["0003"], 2);
});

test("既存選手と過去大会で使用済みのIDは新規登録として扱わない", async () => {
  const { bucket, objects, originals } = setup();
  const input = { "expected-revision": 1, "player-id": "0003" };
  await assert.rejects(() => stagePlayerAddition(bucket, admin, { ...input, "player-id": "0001" }, async () => displayPlayer()), { status: 409 });
  originals[0].tournament["participant-ids"].push("0003");
  await assert.rejects(() => stagePlayerAddition(bucket, admin, input,
    async () => ({ ...displayPlayer(), "management-id": "0003" })), { status: 409 });
  assert.equal(objects.get(currentKey).revision, 1);
  assert.deepEqual(objects.get(currentKey)["domain-locks"], {});
});


test("固定申請の復旧は最新基準で再計算し、旧計算と他人の予約を拒否する", async () => {
  const { bucket, objects, base } = setup();
  const oldInput = await inputFor(bucket);
  // 対象大会を変更せず、別の計算系統更新が先行した状態を模擬します。
  const files = { ...base.files, "/data/tournaments/index.json": JSON.stringify({
    ...JSON.parse(base.files["/data/tournaments/index.json"]), "publish-revision": 2,
  }) };
  const staged = await stagePublication(bucket, 1, files, base["snapshot-ids"], {
    "calculation-players": base["calculation-players"], "rating-replay-history": base["rating-replay-history"],
  });
  objects.set(currentKey, { ...objects.get(currentKey), status: "published", "published-revision": staged.revision });
  const token = "00000000-0000-4000-8000-000000000099";
  await reservePublication(bucket, admin.uid, { token, "expected-revision": 2 });
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, {
    ...oldInput, "reservation-token": token, "recalculate-from-latest": true,
  }, loadKey), { name: "PublicationConflictError" });
  await assert.rejects(() => inputFor(bucket, "00000000-0000-4000-8000-000000000098"), { name: "PublicationBusyError" });
  const next = await inputFor(bucket, token);
  assert.equal(next["expected-revision"], 2);
  const result = await stageTournamentPublication(bucket, admin, proposalId, {
    ...next, "reservation-token": token, "recalculate-from-latest": true,
  }, loadKey);
  assert.equal(result.revision, 3);
});

test("復旧でも対象大会のrevisionが変わっていれば拒否する", async () => {
  const { bucket, objects, proposal } = setup();
  const token = "00000000-0000-4000-8000-000000000099";
  proposal["expected-tournament-revision"] = 0;
  await reservePublication(bucket, admin.uid, { token, "expected-revision": 1 });
  await assert.rejects(() => inputFor(bucket, token), { name: "PublicationConflictError" });
  assert.equal(objects.get(currentKey).revision, 1);
});


// CIの明示的な計測実行だけで使用します。通常の単体テストでは実行しません。
test("公開処理の負荷計測", { skip: process.env.BEYRATE_PUBLICATION_BENCHMARK !== "1" }, async () => {
  const rows = [];
  const cases = [[10, 1], [50, 1], [100, 1], [100, 10], [100, 100]];
  // 先行公開を含まない固定データで、大会総数と実更新数を独立に比較します。
  for (const [total, changed] of cases) {
    const { bucket, objects, base, originals, proposal, metrics } = setup(total, total - changed);
    const files = { ...base.files };
    // 初期候補を現行の暗号化アセット・系統別R2形式に変換します。
    for (const snapshot of originals) {
      const asset = await buildTournamentAsset(snapshot, keyDocument);
      files[asset.path] = JSON.stringify(asset.data);
    }
    files["/data/tournaments/index.json"] = JSON.stringify({
      ...JSON.parse(files["/data/tournaments/index.json"]), "publish-revision": 2,
    });
    const initial = await stagePublication(bucket, 1, files, base["snapshot-ids"], {
      "calculation-players": base["calculation-players"], "rating-replay-history": base["rating-replay-history"],
      "snapshot-catalog": originals.map((snapshot, index) => snapshotCatalogEntry(base["snapshot-ids"][index], snapshot.tournament, snapshot.matches)),
    });
    objects.set(currentKey, { ...objects.get(currentKey), status: "published", "published-revision": initial.revision });
    proposal["expected-revision"] = initial.revision;
    const reservationToken = "00000000-0000-4000-8000-000000000099";

    // 計算入力の取得と確定処理を別々に計測します。CPUはNodeプロセスの使用時間です。
    async function measure(phase, operation) {
      for (const key of Object.keys(metrics)) metrics[key] = 0;
      const cpuStart = process.cpuUsage();
      const start = performance.now();
      const rssStart = process.memoryUsage().rss;
      const result = await operation();
      const cpu = process.cpuUsage(cpuStart);
      rows.push({ total, changed, phase, wallMs: Number((performance.now() - start).toFixed(2)),
        cpuMs: Number(((cpu.user + cpu.system) / 1000).toFixed(2)), rssBeforeBytes: rssStart,
        rssAfterBytes: process.memoryUsage().rss, processMaxRssKiB: process.resourceUsage().maxRSS,
        ...metrics, payloadBytes: Buffer.byteLength(JSON.stringify(result)) });
      return result;
    }
    await reservePublication(bucket, admin.uid, { token: reservationToken, "expected-revision": initial.revision });
    const scope = await measure("calculation-input", () =>
      loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true, compact: true, browserStatistics: true }));
    assert.equal(scope["recalculated-tournament-ids"].length, changed);
    assert.equal(scope["statistics-inputs"].length, total - 1);
    assert.equal(scope.bundles.length, changed);
    assert.equal(rows.at(-1).snapshotGets, changed);
    // 数式計算はここでは実行しません。既存テストの計算値を使い、端末生成アセットの経路を測定します。
    const input = await inputFor(bucket);
    input["reservation-token"] = reservationToken;
    input["statistics-input-updates"] = [collectTournamentStatisticsInput(scope.bundles.find(bundle => bundle.tournament["tournament-id"] === scope.tournamentId))];
    for (const update of input["rating-updates"]) {
      const bundle = scope.bundles.find(item => item.tournament["tournament-id"] === update["tournament-id"]);
      const snapshot = { ...fixture, tournament: { ...bundle.tournament, "public-ratings": update["public-ratings"] },
        matches: bundle.matches, "rating-changes-by-match": update["rating-changes-by-match"] };
      const asset = await buildTournamentAsset(snapshot, keyDocument);
      update["prepared-asset"] = JSON.stringify(asset.data);
    }
    const inputBytes = Buffer.byteLength(JSON.stringify(input));
    const result = await measure("commit", () => stageTournamentPublication(bucket, admin, proposalId, input, loadKey));
    rows.at(-1).payloadBytes = inputBytes;
    assert.equal(result.revision, 3);
    assert.equal(rows.at(-1).snapshotPuts, changed);
    assert.equal(rows.at(-1).snapshotGets, changed);
  }
  // 計測値をCIログ・ジョブサマリーへ出力します。認証情報や大会内容は出しません。
  for (const row of rows) console.log("PUBLICATION_BENCHMARK " + JSON.stringify(row));
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    const header = "| 全大会 | 更新大会 | 段階 | 経過ms | CPU ms | R2 GET | R2 PUT | 原本GET | 原本PUT | 読取B | 書込B | 通信B |";
    const separator = "|" + Array(12).fill("---").join("|") + "|";
    const table = rows.map(row => "| " + [row.total, row.changed, row.phase, row.wallMs, row.cpuMs, row.gets, row.puts,
      row.snapshotGets, row.snapshotPuts, row.readBytes, row.writeBytes, row.payloadBytes].join(" | ") + " |");
    await appendFile(summaryPath, ["## 公開処理の合成データ負荷計測", "", header, separator, ...table, "",
      "NodeのCPU・モックR2の測定です。Cloudflare実CPU・ブラウザ計算時間ではありません。最大RSSはプロセス全体の累積値としてログに記録します。", ""].join("\n"));
  }
});


test("原本一覧がある候補は確定時に更新対象のみを読み、先頭の原本を保持する", async () => {
  const { bucket, objects, base, originals, metrics } = setup(10, 9);
  base["snapshot-catalog"] = originals.map((snapshot, index) => snapshotCatalogEntry(base["snapshot-ids"][index], snapshot.tournament, snapshot.matches));
  const input = await inputFor(bucket);
  metrics.snapshotGets = 0;
  const result = await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  assert.equal(result.revision, 2);
  assert.equal(metrics.snapshotGets, 1);
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  assert.deepEqual(next["snapshot-ids"].slice(0, 9), base["snapshot-ids"].slice(0, 9));
  assert.equal(next["snapshot-catalog"].at(-1).tournament.revision, 2);
  assert.equal(next["snapshot-catalog"].at(-1).id, next["snapshot-ids"].at(-1));
  assert.equal(next["snapshot-catalog"].at(-1)["statistics-input"]["match-count"], 1);
  assert.deepEqual(next["snapshot-catalog"][0], base["snapshot-catalog"][0]);
});

test("原本一覧の破損や対象原本の欠落は確定しない", async () => {
  const { bucket, objects, base, originals } = setup();
  base["snapshot-catalog"] = originals.map((snapshot, index) => snapshotCatalogEntry(base["snapshot-ids"][index], snapshot.tournament, snapshot.matches));
  const input = await inputFor(bucket);
  const target = base["snapshot-catalog"][1];
  target.tournament.revision = 99;
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, input, loadKey));
  target.tournament.revision = 1;
  objects.delete("preview/snapshots/" + target.id + ".json");
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, input, loadKey), { status: 503 });
  assert.equal(objects.get(currentKey).revision, 1);
});


test("統計入力を持たない旧候補は原本を一度読み直し、新形式の一覧に移行する", async () => {
  const { bucket, objects, base, originals, metrics } = setup();
  base["snapshot-catalog"] = originals.map((snapshot, index) => snapshotCatalogEntry(base["snapshot-ids"][index], snapshot.tournament));
  const input = await inputFor(bucket);
  metrics.snapshotGets = 0;
  await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  assert.equal(metrics.snapshotGets, 3);
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  assert.equal(next["snapshot-catalog"].filter(entry => entry["statistics-input"]?.version === 1).length, 3);
});


test("軽量計算入力は対象原本だけ読み、従来形式と同じ統計入力を返す", async () => {
  const { bucket, base, originals, metrics } = setup(10, 9);
  base["snapshot-catalog"] = originals.map((snapshot, index) => snapshotCatalogEntry(base["snapshot-ids"][index], snapshot.tournament, snapshot.matches));
  const legacy = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true });
  assert.equal(legacy.bundles.length, 10);
  assert.equal(legacy["rating-prefix"], undefined);
  metrics.snapshotGets = 0;
  const compact = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true, compact: true });
  assert.equal(metrics.snapshotGets, 1);
  assert.equal(compact.bundles.length, 1);
  assert.equal(compact["rating-prefix"].length, 9);
  assert.deepEqual(compact["statistics-inputs"], legacy.bundles.map(bundle => collectTournamentStatisticsInput(bundle)));
  assert.deepEqual(compact["checkpoint-event-keys"], legacy["checkpoint-event-keys"]);
  assert.deepEqual(compact.bundles[0], legacy.bundles.at(-1));
});

test("旧候補は軽量入力要求でも全原本を返す", async () => {
  const { bucket } = setup();
  const result = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true, compact: true });
  assert.equal(result.bundles.length, 3);
  assert.equal(result["statistics-inputs"], undefined);
  assert.equal(result["rating-prefix"], undefined);
});


// 集計値の数式はブラウザ側テストで検証し、ここでは期間の合流・完全性を検証します。
function statisticsPeriod(scope, key, label = key) {
  return { ...structuredClone(fixture.statistics.cumulative), "scope-type": scope, "scope-key": key, label };
}

function completeStatistics(originals) {
  return {
    ...structuredClone(fixture.statistics),
    tournaments: originals.map(({ tournament }) => statisticsPeriod("tournament", tournament["tournament-id"])).reverse(),
    months: [...new Set(originals.map(({ tournament }) => tournament["held-on"].slice(0, 7)))].sort().reverse()
      .map(month => statisticsPeriod("month", month)),
  };
}

test("統計差分を確定し変更対象外の大会・月を保持する", async () => {
  const { bucket, objects, base, originals, proposal } = setup(14, 13);
  base["snapshot-catalog"] = originals.map((snapshot, index) => snapshotCatalogEntry(base["snapshot-ids"][index], snapshot.tournament, snapshot.matches));
  base["statistics-reuse-version"] = 1;
  const previous = completeStatistics(originals);
  base.files["/data/statistics.json"] = JSON.stringify(previous);
  const scope = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true, compact: true });
  const target = proposal.tournament["tournament-id"];
  assert.deepEqual(scope["statistics-delta-plan"], { "tournament-ids": [target], months: ["2026-12"] });
  const input = await inputFor(bucket);
  input["statistics-mode"] = "delta-v1";
  input.statistics = { ...previous, tournaments: [statisticsPeriod("tournament", target, "更新後")],
    months: [statisticsPeriod("month", "2026-12", "更新月")], cumulative: statisticsPeriod("cumulative", "all", "更新累計") };
  const result = await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  const stats = JSON.parse(next.files["/data/statistics.json"]);
  assert.equal(result.revision, 2);
  assert.equal(next["statistics-reuse-version"], 1);
  assert.equal(stats.tournaments.length, 14);
  assert.equal(stats.tournaments[0].label, "更新後");
  assert.deepEqual(stats.tournaments.slice(1), previous.tournaments.slice(1));
  assert.equal(stats.months[0].label, "更新月");
  assert.deepEqual(stats.months[1], previous.months[1]);
  assert.equal(stats.cumulative.label, "更新累計");
});

test("開催月の移動で空になった旧月を削除し、差分不足・過剰を拒否する", async () => {
  const { bucket, objects, base, originals, proposal } = setup(12, 11);
  base["snapshot-catalog"] = originals.map((snapshot, index) => snapshotCatalogEntry(base["snapshot-ids"][index], snapshot.tournament, snapshot.matches));
  base["statistics-reuse-version"] = 1;
  const previous = completeStatistics(originals);
  base.files["/data/statistics.json"] = JSON.stringify(previous);
  proposal.tournament["held-on"] = "2027-01-01";
  const scope = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true, compact: true });
  assert.deepEqual(scope["statistics-delta-plan"], { "tournament-ids": ["event-11"], months: ["2027-01"] });
  const input = await inputFor(bucket);
  input["statistics-mode"] = "delta-v1";
  input.statistics = { ...previous, tournaments: [statisticsPeriod("tournament", "event-11")], months: [] };
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, input, loadKey), { status: 400 });
  input.statistics.months = [statisticsPeriod("month", "2027-01"), statisticsPeriod("month", "2026-12")];
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, input, loadKey), { status: 400 });
  input.statistics.months.pop();
  await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  assert.deepEqual(JSON.parse(next.files["/data/statistics.json"]).months.map(period => period["scope-key"]), ["2027-01", "2026-11"]);
});

test("旧統計や欠落時は全体生成へ戻し、全期間の確定後に差分を許可する", async () => {
  const { bucket, objects, base, originals } = setup();
  base["snapshot-catalog"] = originals.map((snapshot, index) => snapshotCatalogEntry(base["snapshot-ids"][index], snapshot.tournament, snapshot.matches));
  base["statistics-reuse-version"] = 1;
  const scope = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true, compact: true });
  assert.equal(scope["statistics-delta-plan"], undefined);
  const input = await inputFor(bucket);
  input["statistics-mode"] = "delta-v1";
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, input, loadKey), { status: 400 });
  input["statistics-mode"] = "full-v1";
  input.statistics = completeStatistics(originals);
  await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  assert.equal(next["statistics-reuse-version"], 1);
  assert.equal(JSON.parse(next.files["/data/statistics.json"]).tournaments.length, 3);
});


test("新ブラウザは変更大会の統計入力を生成して送信し、他大会を再集計しない", async () => {
  const { bucket, objects, base, originals } = setup();
  base["snapshot-catalog"] = originals.map((snapshot, index) => snapshotCatalogEntry(base["snapshot-ids"][index], snapshot.tournament, snapshot.matches));
  const scope = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true, compact: true, browserStatistics: true });
  assert.equal(scope["statistics-input-mode"], "browser-v1");
  assert.deepEqual(scope["statistics-inputs"].map(item => item["tournament-id"]), ["event-0", "event-2"]);
  const target = scope.bundles.find(bundle => bundle.tournament["tournament-id"] === scope.tournamentId);
  const input = await inputFor(bucket);
  const generated = collectTournamentStatisticsInput(target);
  input["statistics-input-updates"] = [];
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, input, loadKey), { status: 400 });
  input["statistics-input-updates"] = [{ ...generated, "match-count": target.matches.length + 1 }];
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, input, loadKey), { status: 400 });
  input["statistics-input-updates"] = [generated];
  await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  assert.deepEqual(next["snapshot-catalog"][1]["statistics-input"], generated);
  assert.deepEqual(next["snapshot-catalog"][2]["statistics-input"], base["snapshot-catalog"][2]["statistics-input"]);
});

test("旧候補の新ブラウザは全大会の統計入力を生成して移行できる", async () => {
  const { bucket, objects } = setup();
  const scope = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true, compact: true, browserStatistics: true });
  assert.equal(scope["statistics-input-mode"], "browser-v1");
  assert.equal(scope["statistics-inputs"], undefined);
  const input = await inputFor(bucket);
  input["statistics-input-updates"] = scope.bundles.map(bundle => collectTournamentStatisticsInput(bundle));
  await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  assert.equal(next["snapshot-catalog"].length, 3);
  assert.equal(next["snapshot-catalog"].every(item => !!item["statistics-input"]), true);
});


test("旧版と大会専用版の混在候補から次回の大会更新を実行できる", async () => {
  const { bucket, objects, base, originals, proposal } = setup();
  const input = await inputFor(bucket);
  await stageTournamentPublication(bucket, admin, proposalId, input, loadKey);
  const head = objects.get(currentKey);
  const next = await hydrateDomainCandidate(bucket, objects.get(head["candidate-key"]));
  const preserved = objects.get("preview/snapshots/" + next["snapshot-ids"][0] + ".json").snapshot;
  const updated = objects.get("preview/snapshots/" + next["snapshot-ids"][1] + ".json").snapshot;
  assert.equal(preserved.version, 1);
  assert.equal(updated.version, 2);
  assert.equal(Object.hasOwn(updated, "rating-state"), false);
  assert.equal(Object.hasOwn(updated, "statistics"), false);
  // 次回公開の基準を模擬し、既存原本と新原本の両方を読めることを確認します。
  objects.set(currentKey, { ...head, status: "published", "published-revision": 2, "proposal-id": null });
  proposal["expected-revision"] = 2;
  proposal["expected-tournament-revision"] = 2;
  proposal.tournament.revision = 3;
  const scope = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true, compact: true, browserStatistics: true });
  assert.equal(scope.revision, 2);
  assert.deepEqual(scope["recalculated-tournament-ids"], ["event-1", "event-2"]);
  const nextInput = await inputFor(bucket);
  await stageTournamentPublication(bucket, admin, proposalId, nextInput, loadKey);
  assert.equal(objects.get(currentKey).revision, 3);
  assert.deepEqual(objects.get("preview/snapshots/" + base["snapshot-ids"][0] + ".json").snapshot, originals[0]);
});


test("既存公開の全大会を新形式へ変換し、公開ファイル・版・レート履歴を完全に維持する", async () => {
  const { bucket, objects, base, originals, metrics } = setup();
  const superAdmin = { uid: "super", role: "super-admin" };
  const dry = await migrateTournamentSnapshots(bucket, superAdmin, { "expected-revision": 1, mode: "dry-run" });
  assert.equal(dry["converted-count"], 3);
  assert.ok(dry["after-bytes"] < dry["before-bytes"]);
  assert.equal(metrics.puts, 0);
  await assert.rejects(() => migrateTournamentSnapshots(bucket, admin, { "expected-revision": 1, mode: "apply" }), { status: 403 });
  const result = await migrateTournamentSnapshots(bucket, superAdmin, { "expected-revision": 1, mode: "apply" });
  assert.equal(result.status, "migrated");
  const head = objects.get(currentKey);
  assert.equal(head.revision, 1);
  assert.equal(head["published-revision"], 1);
  assert.equal(head.status, "published");
  assert.equal(head["snapshot-migration-backup-key"], candidateKey);
  assert.equal(head["candidate-key"], head["published-candidate-key"]);
  const next = await hydrateDomainCandidate(bucket, objects.get(head["candidate-key"]));
  assert.deepEqual(next.files, base.files);
  assert.deepEqual(next["rating-replay-history"], base["rating-replay-history"]);
  assert.deepEqual(next["calculation-players"], base["calculation-players"]);
  for (const [index, id] of next["snapshot-ids"].entries()) {
    const snapshot = objects.get("preview/snapshots/" + id + ".json").snapshot;
    assert.equal(snapshot.version, 2);
    assert.deepEqual(snapshot.tournament, originals[index].tournament);
    assert.deepEqual(snapshot.matches, originals[index].matches);
    assert.deepEqual(snapshot["rating-changes-by-match"], originals[index]["rating-changes-by-match"]);
    assert.equal(Object.hasOwn(snapshot, "rating-state"), false);
    assert.equal(Object.hasOwn(snapshot, "statistics"), false);
    assert.deepEqual(objects.get("preview/snapshots/" + base["snapshot-ids"][index] + ".json").snapshot, originals[index]);
  }
  assert.equal(next["snapshot-catalog"].length, 3);
  const writes = metrics.puts;
  const repeated = await migrateTournamentSnapshots(bucket, superAdmin, { "expected-revision": 1, mode: "apply" });
  assert.equal(repeated.status, "already-migrated");
  assert.equal(metrics.puts, writes);
  const scope = await loadScopedPublicationInput(bucket, admin, proposalId, { requireCalculationBase: true, compact: true, browserStatistics: true });
  assert.equal(scope.revision, 1);
  assert.equal(scope["statistics-input-mode"], "browser-v1");
  assert.equal(scope.bundles.length, 2);
});

test("移行中の書き込み失敗では元の候補を維持し、最初から再実行できる", async () => {
  const { bucket, objects } = setup();
  const superAdmin = { uid: "super", role: "super-admin" };
  const before = structuredClone(objects.get(currentKey));
  const failing = { get: bucket.get, async put(key, value, options) {
    if (key.startsWith("preview/publications/candidates/")) throw new Error("write interrupted");
    return bucket.put(key, value, options);
  } };
  await assert.rejects(() => migrateTournamentSnapshots(failing, superAdmin, { "expected-revision": 1, mode: "apply" }), /interrupted/);
  assert.deepEqual(objects.get(currentKey), before);
  const result = await migrateTournamentSnapshots(bucket, superAdmin, { "expected-revision": 1, mode: "apply" });
  assert.equal(result.status, "migrated");
});

test("他の公開予約中は移行しない", async () => {
  const { bucket, objects } = setup();
  const superAdmin = { uid: "super", role: "super-admin" };
  const token = "00000000-0000-4000-8000-000000000099";
  await reservePublication(bucket, admin.uid, { token, "expected-revision": 1 });
  await assert.rejects(() => migrateTournamentSnapshots(bucket, superAdmin, { "expected-revision": 1, mode: "apply" }), { name: "PublicationBusyError" });
  assert.equal(objects.get(currentKey)["candidate-key"], candidateKey);
});


test("通常公開APIは移行前の原本を拒否し、移行後の新形式だけで計算できる", async () => {
  const { bucket, objects, originals } = setup();
  const superAdmin = { uid: "super", role: "super-admin" };
  const options = { requireCalculationBase: true, compact: true, browserStatistics: true, requireNewFormat: true };
  await assert.rejects(() => loadScopedPublicationInput(bucket, admin, proposalId, options), { status: 503 });
  const oldInput = await inputFor(bucket);
  await assert.rejects(() => stageTournamentPublication(bucket, admin, proposalId, oldInput, loadKey, { requireNewFormat: true }), { status: 400 });
  await migrateTournamentSnapshots(bucket, superAdmin, { "expected-revision": 1, mode: "apply" });
  const scope = await loadScopedPublicationInput(bucket, admin, proposalId, options);
  assert.equal(scope["statistics-input-mode"], "browser-v1");
  assert.equal(scope["statistics-inputs"].length, 2);
  assert.equal(scope.bundles.length, 2);
  const input = await inputFor(bucket);
  input["statistics-mode"] = "full-v1";
  input.statistics = completeStatistics(originals);
  input["statistics-input-updates"] = [collectTournamentStatisticsInput(scope.bundles.find(bundle => bundle.tournament["tournament-id"] === scope.tournamentId))];
  const basis = {
    "0001": { "rating-before": 1500, "deviation-before": 100, "rating-after": 1510, "contribution-deviation": 90 },
    "0002": { "rating-before": 1500, "deviation-before": 100, "rating-after": 1490, "contribution-deviation": 90 },
  };
  for (const update of input["rating-updates"]) {
    delete update["rating-changes-by-match"];
    update["match-rating-basis"] = basis;
    const bundle = scope.bundles.find(item => item.tournament["tournament-id"] === update["tournament-id"]);
    const snapshot = { version: 2, tournament: { ...bundle.tournament, "public-ratings": update["public-ratings"] }, matches: bundle.matches,
      "match-rating-basis": basis };
    update["prepared-asset"] = JSON.stringify((await buildTournamentAsset(snapshot, keyDocument)).data);
  }
  await stageTournamentPublication(bucket, admin, proposalId, input, loadKey, { requireNewFormat: true });
  const next = await hydrateDomainCandidate(bucket, objects.get(objects.get(currentKey)["candidate-key"]));
  assert.equal(next["snapshot-format"], 2);
  assert.equal(next["snapshot-catalog"].length, 3);
});
