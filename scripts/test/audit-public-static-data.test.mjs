import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { snapshotPublicStaticData, compareStaticDirectories } from "../audit-public-static-data.mjs";

// ネットワークの代わりに固定JSONを返し、外部サービスへのアクセスを防止します。
function jsonResponse(body) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function fixtures() {
  const files = {
    "/data/tournaments/index.json": { version: 1, tournaments: [
      { "tournament-id": "test-1", month: "2026-11" },
    ] },
    "/data/tournaments/2026-11.json": {
      month: "2026-11",
      tournaments: { "test-1": { ratings: [] } },
      "private-data": { "key-id": "test-key", cipher: "encrypted" },
    },
  };
  for (const path of ["/data/players.json", "/data/parts.json",
    "/data/rating-state.json", "/data/notices.json", "/data/statistics.json"]) {
    files[path] = { version: 1 };
  }
  const fetcher = async (url) => {
    const parsed = new URL(url);
    const data = files[parsed.pathname];
    return data ? jsonResponse(data) : new Response("", { status: 404 });
  };
  return { files, fetcher };
}

test("大会一覧から月別JSONを収集し、暗号化領域を含めてSHA-256を保存する", async () => {
  const root = await mkdtemp(join(tmpdir(), "beyrate-static-audit-"));
  const dir = join(root, "snapshot");
  const { fetcher } = fixtures();
  const manifest = await snapshotPublicStaticData({
    outputDir: dir, fetcher,
  });

  assert.equal(manifest["tournament-count"], 1);
  assert.equal(manifest["file-count"], 7);
  const original = await readFile(join(dir, "data/tournaments/2026-11.json"));
  assert.match(original.toString("utf8"), /encrypted/);
  assert.equal(
    manifest.files.find((item) => item.path === "/data/tournaments/2026-11.json").sha256,
    createHash("sha256").update(original).digest("hex"),
  );

  // コピーしたR2エクスポートと完全一致した場合だけ matched を返します。
  const target = join(root, "target");
  for (const entry of manifest.files) {
    const dest = join(target, entry.path.slice(1));
    await mkdir(join(dest, ".."), { recursive: true });
    await writeFile(dest, await readFile(join(dir, entry.path.slice(1))));
  }
  const comparison = await compareStaticDirectories({ snapshotDir: dir, targetDir: target });
  assert.equal(comparison.length, 7);
  assert.ok(comparison.every((item) => item.status === "matched"));
});

test("一覧の並びに関係なく月別JSONを月順で1回ずつ取得する", async () => {
  const root = await mkdtemp(join(tmpdir(), "beyrate-static-audit-"));
  const { files, fetcher } = fixtures();
  files["/data/tournaments/index.json"].tournaments.push(
    { "tournament-id": "test-2", month: "2026-09" },
    { "tournament-id": "test-3", month: "2026-11" },
  );
  files["/data/tournaments/2026-09.json"] = {
    month: "2026-09", tournaments: { "test-2": { ratings: [] } }, "private-data": { "key-id": "fixture" },
  };
  files["/data/tournaments/2026-11.json"].tournaments["test-3"] = { ratings: [] };
  const monthRequests = [];
  const manifest = await snapshotPublicStaticData({
    outputDir: join(root, "snapshot"),
    fetcher: async url => {
      const { pathname } = new URL(url);
      if (/\/2026-\d{2}\.json$/.test(pathname)) monthRequests.push(pathname);
      return fetcher(url);
    },
  });

  assert.equal(manifest["tournament-count"], 3);
  assert.deepEqual(monthRequests, ["/data/tournaments/2026-09.json", "/data/tournaments/2026-11.json"]);
});

test("同じバックアップ先への再実行を拒否する", async () => {
  const root = await mkdtemp(join(tmpdir(), "beyrate-static-audit-"));
  const dir = join(root, "snapshot");
  const { fetcher } = fixtures();
  await snapshotPublicStaticData({ outputDir: dir, fetcher });
  await assert.rejects(snapshotPublicStaticData({ outputDir: dir, fetcher }), {
    code: "EEXIST",
  });
});

test("保存済みファイルの改変・R2側の欠落を検出する", async () => {
  const root = await mkdtemp(join(tmpdir(), "beyrate-static-audit-"));
  const dir = join(root, "snapshot");
  const { fetcher } = fixtures();
  await snapshotPublicStaticData({ outputDir: dir, fetcher });
  const target = join(root, "target");
  await mkdir(target);
  const results = await compareStaticDirectories({ snapshotDir: dir, targetDir: target });
  assert.ok(results.every((item) => item.status === "missing"));

  await writeFile(join(dir, "data/players.json"), "{}");
  await assert.rejects(
    compareStaticDirectories({ snapshotDir: dir, targetDir: target }),
    /SHA-256が一致しません/,
  );
});

test("大会データが欠けていれば完了マニフェストを作らない", async () => {
  const root = await mkdtemp(join(tmpdir(), "beyrate-static-audit-"));
  const dir = join(root, "snapshot");
  const { files, fetcher } = fixtures();
  delete files["/data/tournaments/2026-11.json"];
  await assert.rejects(
    snapshotPublicStaticData({ outputDir: dir, fetcher }),
    /取得できません/,
  );
  await assert.rejects(readFile(join(dir, "manifest.json")), { code: "ENOENT" });
});

test("監査CLIは未定義のオプションをファイル操作や通信前に拒否する", () => {
  const script = fileURLToPath(new URL("../audit-public-static-data.mjs", import.meta.url));
  for (const [command, expectedError] of [
    ["snapshot", "snapshot は --output と --source だけ指定できます。"],
    ["compare", "compare は --snapshot と --target だけ指定できます。"],
  ]) {
    const result = spawnSync(process.execPath, [script, command, "--unexpected", "fixture"], { encoding: "utf8", timeout: 3000 });
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(expectedError));
    assert.equal(result.stdout, "");
  }
});
