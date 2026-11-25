import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertMigrationSourceCurrent } from "../initial-migration-source.mjs";

async function fixture(run) {
  const dir = await mkdtemp(join(tmpdir(), "migration-source-"));
  const documents = {
    "tournaments/index.json": { tournaments: [{ month: "2026-11" }] },
    "players.json": { players: [] }, "parts.json": { parts: [] },
    "rating-state.json": {}, "statistics.json": {}, "notices.json": {},
    "tournaments/2026-11.json": { month: "2026-11", tournaments: {} },
  };
  try {
    await mkdir(join(dir, "tournaments"));
    for (const [path, value] of Object.entries(documents)) {
      await writeFile(join(dir, path), JSON.stringify(value));
    }
    await run(dir, documents);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("source check compares every backup file and rereads the index", async () => {
  await fixture(async (dir, documents) => {
    const calls = [];
    const result = await assertMigrationSourceCurrent(dir, async (url, options) => {
      const parsed = new URL(url);
      assert.equal(parsed.origin, "https://beyrate-prod-data.web.app");
      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "error");
      const path = parsed.pathname.slice("/data/".length);
      calls.push(path);
      return Response.json(documents[path]);
    });
    assert.equal(result["source-files-verified"], 7);
    assert.equal(calls.length, 8);
    assert.equal(calls.at(-1), "tournaments/index.json");
  });
});

test("source check rejects changed published masters", async () => {
  await fixture(async (dir, documents) => {
    await assert.rejects(assertMigrationSourceCurrent(dir, async url => {
      const path = new URL(url).pathname.slice("/data/".length);
      return Response.json(path === "players.json" ? { players: ["changed"] } : documents[path]);
    }), /players\.json/);
  });
});

test("source check rejects an index updated during verification", async () => {
  await fixture(async (dir, documents) => {
    let indexReads = 0;
    await assert.rejects(assertMigrationSourceCurrent(dir, async url => {
      const path = new URL(url).pathname.slice("/data/".length);
      if (path === "tournaments/index.json" && ++indexReads === 2) {
        return Response.json({ tournaments: [] });
      }
      return Response.json(documents[path]);
    }), /tournaments\/index\.json/);
  });
});
