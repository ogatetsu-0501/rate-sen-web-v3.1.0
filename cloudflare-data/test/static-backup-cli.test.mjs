import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareStaticCatalog } from "../storage/static-data-catalog.mjs";
import { backupStaticData } from "../static-backup-cli.mjs";

async function setup() {
  const prepared = await prepareStaticCatalog(undefined, undefined, 7, {
    "/data/players.json": '{"players":[]}',
    "/data/notices.json": '{"notices":[]}',
  });
  const base = { "expected-revision": 7, "catalog-digest": prepared["catalog-digest"],
    "expected-active": { versionId: "00000000-0000-4000-8000-000000000001", deploymentId: "00000000-0000-4000-8000-000000000002" } };
  const state = { changeBase: false, corrupt: false, calls: [] };
  const fetcher = async (url, options) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, "https://beyrate-data-preview.ogatetsushop.workers.dev");
    assert.equal(options.redirect, "error");
    state.calls.push(parsed.pathname);
    if (parsed.pathname.startsWith("/api/")) {
      assert.equal(options.headers.authorization, "Bearer token");
      if (parsed.pathname.endsWith("/base")) return Response.json(state.changeBase && state.calls.filter(path => path.endsWith("/base")).length > 1
        ? { ...base, "expected-revision": 8 } : base);
      assert.equal(parsed.pathname, "/api/preview/static-migration/verify");
      return Response.json({ status: "verified", revision: 7, "catalog-digest": base["catalog-digest"],
        "file-count": Object.keys(prepared.manifest).length });
    }
    assert.ok(!options.headers);
    assert.equal(options.method, "GET");
    const entry = prepared.manifest[parsed.pathname];
    if (state.corrupt && parsed.pathname.endsWith("/players.json")) return new Response("{}");
    return new Response(Buffer.from(await prepared.get(entry.hash), "base64").toString("utf8"));
  };
  return { prepared, base, state, fetcher };
}

test("全JSONを確定版と照合して退避し、既存フォルダを上書きしない", async () => {
  const root = await mkdtemp(join(tmpdir(), "beyrate-static-"));
  try {
    const { prepared, base, fetcher } = await setup();
    const output = join(root, "backup");
    const report = await backupStaticData("token", output, fetcher);
    assert.equal(report["catalog-digest"], base["catalog-digest"]);
    assert.deepEqual(JSON.parse(await readFile(join(output, "report.json"), "utf8")), report);
    for (const [path, entry] of Object.entries(prepared.manifest)) {
      assert.equal((await readFile(join(output, "assets", path.slice(1)))).toString("base64"), await prepared.get(entry.hash));
    }
    await assert.rejects(() => backupStaticData("token", output, fetcher), { code: "EEXIST" });
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("途中の破損・配信版変更では完了レポートを作成しない", async () => {
  const root = await mkdtemp(join(tmpdir(), "beyrate-static-"));
  try {
    for (const condition of ["corrupt", "changeBase"]) {
      const { state, fetcher } = await setup();
      state[condition] = true;
      const output = join(root, condition);
      await assert.rejects(() => backupStaticData("token", output, fetcher));
      await assert.rejects(() => access(join(output, "report.json")), { code: "ENOENT" });
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});
