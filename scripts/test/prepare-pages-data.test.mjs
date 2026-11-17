import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile, mkdir, access, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { preparePagesData } from "../prepare-pages-data.mjs";

// 全テスト共通で、形式が正しい暗号化データを用意します。
const encrypted = { "key-id": "private-v1", iv: "sample-iv", ciphertext: "sample-cipher" };
const sources = {
  "data/seasons/legacy.json": {
    version: 2,
    "season-id": "legacy",
    tournaments: {
      tournament1: {
        "public-data": {
          "held-on": "2026-09-12",
          "participant-ids": ["player1"],
          matches: [],
          ratings: [],
        },
        "private-data": encrypted,
      },
    },
  },
  "data/seasons/legacy-rating-snapshots.json": {
    version: 1,
    "season-id": "legacy",
    verified: true,
    tournaments: {
      tournament1: { "held-on": "2026-09-12", "rating-states": {} },
    },
  },
  "data/battle-analysis/batches.v2.json": {
    version: 2,
    batches: { batch1: { "created-at": "2026-11-10", "private-data": encrypted } },
  },
};

// ローカル検証済みの移行用JSONとマニフェストを模擬します。
async function makeFixture() {
  const root = await mkdtemp(join(tmpdir(), "beyrate-pages-"));
  const sourcePaths = {};
  const files = {};
  for (const [key, value] of Object.entries(sources)) {
    const path = join(root, key.replaceAll("/", "-"));
    const bytes = Buffer.from(JSON.stringify(value));
    await writeFile(path, bytes);
    const option = key.includes("snapshots") ? "--snapshots"
      : key.includes("battle-analysis") ? "--battle" : "--season";
    sourcePaths[option] = path;
    files[key] = {
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.length,
    };
  }
  const manifestPath = join(root, "manifest.json");
  await writeFile(manifestPath, JSON.stringify({ version: 1, status: "validated", files }));
  return { root, sourcePaths, manifestPath, outputDir: join(root, "pages-data") };
}

test("検証済み3ファイルをバイト単位でそのままPages配信用に配置する", async () => {
  const fixture = await makeFixture();
  try {
    const result = await preparePagesData(fixture);
    assert.equal(result.fileCount, 3);
    for (const [key, value] of Object.entries(sources)) {
      const copied = await readFile(join(fixture.outputDir, key), "utf8");
      assert.deepEqual(JSON.parse(copied), value);
    }
    const headers = await readFile(join(fixture.outputDir, "_headers"), "utf8");
    assert.match(headers, /Access-Control-Allow-Origin: \*/);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("ファイル改変を検出して一切出力しない", async () => {
  const fixture = await makeFixture();
  try {
    await writeFile(fixture.sourcePaths["--season"], "{}");
    await assert.rejects(() => preparePagesData(fixture), /マニフェストと一致しない/);
    await assert.rejects(() => access(fixture.outputDir));
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("未検証マニフェストを拒否する", async () => {
  const fixture = await makeFixture();
  try {
    const manifest = JSON.parse(await readFile(fixture.manifestPath, "utf8"));
    manifest.status = "draft";
    await writeFile(fixture.manifestPath, JSON.stringify(manifest));
    await assert.rejects(() => preparePagesData(fixture), /未検証/);
    await assert.rejects(() => access(fixture.outputDir));
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("既存の出力先は上書きしない", async () => {
  const fixture = await makeFixture();
  try {
    await mkdir(fixture.outputDir);
    await assert.rejects(() => preparePagesData(fixture), /EEXIST/);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});
