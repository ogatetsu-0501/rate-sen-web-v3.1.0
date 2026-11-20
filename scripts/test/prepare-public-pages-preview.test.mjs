import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { preparePublicPagesPreview } from "../prepare-public-pages-preview.mjs";

const TOURNAMENT_ID = "tournament-test-1";
const MONTH = "2026-11";
const ENCRYPTED = {
  "key-id": "private-v1",
  iv: "encrypted-iv",
  ciphertext: "encrypted-data",
};

// 実際のFirebaseやR2には接続せず、監査済みバックアップを再現します。
async function makeFixture({ changedRating = false, extraPrivateField = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), "beyrate-pages-preview-"));
  const snapshotDir = join(root, "backup");
  const outputDir = join(root, "preview");
  const legacyFile = join(root, "legacy.json");
  const snapshotsFile = join(root, "snapshots.json");
  await mkdir(join(snapshotDir, "data", "tournaments"), { recursive: true });

  const publicTournament = {
    "tournament-name": "検証大会",
    "held-on": "2026-11-10",
    "participant-ids": ["0001", "0002"],
    "preliminary-league-count": 1,
    "preliminary-match-count": 1,
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: ["0001", "0002"] },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": { A: ["0001", "0002"] },
    "preliminary-finalized-at": "",
    "placement-player-ids": ["0001", "0002"],
    matches: [{
      "match-id": "match-1",
      "player-1-id": "0001",
      "player-2-id": "0002",
      phase: "qualifying",
      group: "A",
      round: "予選総当たり",
      "match-order": 1,
      "is-forfeit": false,
    }],
    ratings: [{ "player-id": "0001", rating: 1501, "rating-change": 1 }],
    "finalized-at": "2026-11-10T00:00:00Z",
    "created-at": "2026-11-10T00:00:00Z",
    "updated-at": "2026-11-10T00:00:00Z",
    revision: 1,
  };
  const archivedTournament = structuredClone(publicTournament);
  if (changedRating) {
    archivedTournament.ratings[0].rating = 1800;
  }
  if (extraPrivateField) {
    archivedTournament.matches[0].password = "unexpected-secret";
  }

  const index = {
    version: 1, "generated-at": "2026-11-19T02:00:00Z",
    tournaments: [{
      "tournament-id": TOURNAMENT_ID,
      "tournament-name": "検証大会",
      "held-on": "2026-11-10",
      month: MONTH,
      "participant-ids": ["0001", "0002"],
      "top-four": ["0001", "0002"],
      "owner-uid": "PRIVATE-OWNER",
    }],
  };
  const files = [
    ["/data/players.json", {
      version: 1, "generated-at": "2026-11-19T02:00:00Z",
      players: [{ "player-id": "0001", "public-name": "テスト選手", "is-active": true, "login-id": "SECRET" }],
    }],
    ["/data/parts.json", {
      version: 1, "updated-at": "2026-11-19T02:00:00Z",
      categories: [], parts: [],
    }],
    ["/data/rating-state.json", {
      version: 1, "last-tournament-id": TOURNAMENT_ID,
      "updated-at": "2026-11-19T02:00:00Z",
      players: { "0001": { rating: 1501, deviation: 100, volatility: 0.06, "absence-count": 0 } },
    }],
    ["/data/tournaments/index.json", index],
    ["/data/notices.json", {
      version: 1, "generated-at": "2026-11-19T02:00:00Z", notices: [],
    }],
    ["/data/statistics.json", {
      version: 1, "generated-at": "2026-11-19T02:00:00Z",
      settings: { tournament: 10, month: 10, cumulative: 10 },
      tournaments: [], months: [], cumulative: null,
    }],
    ["/data/tournaments/2026-11.json", {
      version: 1, month: MONTH, "generated-at": "2026-11-19T02:00:00Z",
      tournaments: { [TOURNAMENT_ID]: publicTournament },
      "private-data": ENCRYPTED,
    }],
  ];
  const manifestFiles = [];
  for (const [path, json] of files) {
    const bytes = Buffer.from(JSON.stringify(json));
    await writeFile(join(snapshotDir, path.slice(1)), bytes);
    manifestFiles.push({
      path,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
  }
  await writeFile(join(snapshotDir, "manifest.json"), JSON.stringify({
    "schema-version": 1, files: manifestFiles,
  }));
  await writeFile(legacyFile, JSON.stringify({
    version: 2, "season-id": "legacy",
    tournaments: {
      [TOURNAMENT_ID]: {
        "public-data": archivedTournament,
        "private-data": ENCRYPTED,
      },
    },
  }));
  await writeFile(snapshotsFile, JSON.stringify({
    version: 1, "season-id": "legacy", verified: true,
    tournaments: {
      [TOURNAMENT_ID]: { "held-on": "2026-11-10", "rating-states": {} },
    },
  }));
  return { snapshotDir, legacyFile, snapshotsFile, outputDir };
}

test("7種類の公開専用ファイルを生成し、秘密項目を含まない", async () => {
  const fixture = await makeFixture();
  const result = await preparePublicPagesPreview(fixture);
  assert.equal(result.status, "preview-only");
  assert.equal(result["file-count"], 7);
  assert.equal(result["tournament-count"], 1);
  assert.equal(result["match-count"], 1);
  const month = JSON.parse(await readFile(
    join(fixture.outputDir, "data", "tournaments", "2026-11.json"), "utf8",
  ));
  const players = JSON.parse(await readFile(
    join(fixture.outputDir, "data", "players.json"), "utf8",
  ));
  const index = JSON.parse(await readFile(
    join(fixture.outputDir, "data", "tournaments", "index.json"), "utf8",
  ));
  const headers = await readFile(join(fixture.outputDir, "_headers"), "utf8");
  assert.equal(month.tournaments[TOURNAMENT_ID].ratings[0].rating, 1501);
  assert.equal(Object.hasOwn(month, "private-data"), false);
  assert.equal(Object.hasOwn(players.players[0], "login-id"), false);
  assert.equal(Object.hasOwn(index.tournaments[0], "owner-uid"), false);
  assert.match(headers, /Access-Control-Allow-Origin/);
});

test("R2とFirebaseの公開レートが食い違う場合は生成を停止する", async () => {
  const fixture = await makeFixture({ changedRating: true });
  await assert.rejects(preparePublicPagesPreview(fixture), /照合に差異/);
});

test("監査では見ない余計な非公開フィールドを公開JSONから除去する", async () => {
  const fixture = await makeFixture({ extraPrivateField: true });
  const result = await preparePublicPagesPreview(fixture);
  assert.equal(result.status, "preview-only");
  const bytes = await readFile(join(fixture.outputDir, "data", "tournaments", "2026-11.json"), "utf8");
  assert.equal(bytes.includes("unexpected-secret"), false);
});

test("既存出力フォルダーには上書きしない", async () => {
  const fixture = await makeFixture();
  await mkdir(fixture.outputDir);
  await assert.rejects(preparePublicPagesPreview(fixture), /EEXIST/);
});
