import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { auditLegacySeason } from "../audit-legacy-season.mjs";

// 実際のサービスには接続せず、最小の大会データを使って監査処理を確認します。
async function prepareFixture({ changed = false, missingSnapshot = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), "beyrate-legacy-audit-"));
  const snapshotDir = join(root, "snapshot");
  const dataDir = join(snapshotDir, "data");
  const tournamentDir = join(dataDir, "tournaments");
  await mkdir(tournamentDir, { recursive: true });

  const id = "tournament-1";
  const tournament = {
    "tournament-name": "大会A",
    "held-on": "2026-11-10",
    "participant-ids": ["player-1", "player-2"],
    matches: [{ "match-id": "match-1" }],
    ratings: [{ "player-id": "player-1", rating: 1520 }],
  };
  const index = { version: 1, tournaments: [{ "tournament-id": id, month: "2026-11" }] };
  const monthly = {
    version: 1,
    month: "2026-11",
    tournaments: { [id]: tournament },
    "private-data": { "key-id": "key-1", iv: "encrypted", ciphertext: "hidden" },
  };
  const files = [
    ["/data/tournaments/index.json", index],
    ["/data/tournaments/2026-11.json", monthly],
  ];
  const manifestEntries = [];
  for (const [path, json] of files) {
    const bytes = Buffer.from(JSON.stringify(json));
    await writeFile(join(snapshotDir, path.slice(1)), bytes);
    manifestEntries.push({
      path,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
  }
  await writeFile(
    join(snapshotDir, "manifest.json"),
    JSON.stringify({ "schema-version": 1, files: manifestEntries }),
  );

  const legacyFile = join(root, "legacy.json");
  const snapshotsFile = join(root, "snapshots.json");
  const published = structuredClone(tournament);
  if (changed) {
    published.matches = [];
  }
  await writeFile(legacyFile, JSON.stringify({
    version: 2,
    "season-id": "legacy",
    tournaments: {
      [id]: {
        "public-data": published,
        "private-data": { "key-id": "key-1", iv: "nonce", ciphertext: "encrypted" },
      },
    },
  }));
  await writeFile(snapshotsFile, JSON.stringify({
    version: 1,
    "season-id": "legacy",
    verified: true,
    tournaments: missingSnapshot ? {} : {
      [id]: { "held-on": "2026-11-10", "rating-states": {} },
    },
  }));
  return { snapshotDir, legacyFile, snapshotsFile };
}

test("大会ID・試合数・公開データとスナップショットが一致する", async () => {
  const fixture = await prepareFixture();
  const result = await auditLegacySeason(fixture);
  assert.equal(result.status, "matched");
  assert.equal(result["source-tournament-count"], 1);
  assert.equal(result["r2-tournament-count"], 1);
  assert.equal(result["snapshot-tournament-count"], 1);
  assert.equal(result["source-match-count"], 1);
  assert.equal(result["r2-match-count"], 1);
  assert.deepEqual(result.issues, []);
});

test("移行時の試合欠落を検知する", async () => {
  const result = await auditLegacySeason(await prepareFixture({ changed: true }));
  assert.equal(result.status, "needs-review");
  assert.ok(result.issues.some((entry) => entry.includes("matches")));
});

test("レートスナップショットの欠落を検知する", async () => {
  const result = await auditLegacySeason(await prepareFixture({ missingSnapshot: true }));
  assert.equal(result.status, "needs-review");
  assert.ok(result.issues.some((entry) => entry.includes("大会ID集合が一致しません")));
});

test("バックアップが改変されていれば検証を中断する", async () => {
  const fixture = await prepareFixture();
  await writeFile(join(fixture.snapshotDir, "data/tournaments/index.json"), "{}");
  await assert.rejects(auditLegacySeason(fixture), /改変されています/);
});
