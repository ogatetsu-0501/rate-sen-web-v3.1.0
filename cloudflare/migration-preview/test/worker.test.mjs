import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import worker from "../src/index.js";

function environment() {
  const seasonHits = [];
  const battleHits = [];
  const bucket = (hits) => ({
    async get(key) {
      hits.push(key);
      return { body: JSON.stringify({ version: 2 }), httpEtag: '"sha-test"' };
    },
    async head(key) {
      hits.push(key);
      return { httpEtag: '"sha-test"' };
    },
  });
  return {
    seasonHits,
    battleHits,
    env: {
      BEYRATE_DATA_BUCKET: bucket(seasonHits),
      BATTLE_ANALYSIS_BUCKET: bucket(battleHits),
      ALLOWED_ORIGINS: "https://beyrate-prod.web.app",
    },
  };
}

describe("R2移行プレビューWorker", () => {
  it("シーズンと詳細対戦を別々のR2バケットから配信する", async () => {
    const context = environment();
    const season = await worker.fetch(new Request("https://worker.example/data/seasons/legacy.json"), context.env);
    const battle = await worker.fetch(new Request("https://worker.example/data/battle-analysis/batches.v2.json"), context.env);
    assert.equal(season.status, 200);
    assert.equal(battle.status, 200);
    assert.deepEqual(context.seasonHits, ["data/seasons/legacy.json"]);
    assert.deepEqual(context.battleHits, ["data/battle-analysis/batches.v2.json"]);
  });

  it("既存batches.jsonと任意のR2キーの取得を拒否する", async () => {
    const context = environment();
    for (const path of ["/data/battle-analysis/batches.json", "/secret/private-data.json", "/data/seasons/../private.json"]) {
      const response = await worker.fetch(new Request("https://worker.example" + path), context.env);
      assert.equal(response.status, 404);
    }
    assert.deepEqual(context.battleHits, []);
    assert.deepEqual(context.seasonHits, []);
  });

  it("POST・PUT・DELETEは常に拒否する", async () => {
    const context = environment();
    for (const method of ["POST", "PUT", "DELETE"]) {
      const response = await worker.fetch(new Request("https://worker.example/data/seasons/legacy.json", { method }), context.env);
      assert.equal(response.status, 405);
    }
  });

  it("指定した公開サイトのOriginだけCORSを許可する", async () => {
    const context = environment();
    const allowed = await worker.fetch(new Request("https://worker.example/data/seasons/legacy.json", {
      headers: { Origin: "https://beyrate-prod.web.app" },
    }), context.env);
    const denied = await worker.fetch(new Request("https://worker.example/data/seasons/legacy.json", {
      headers: { Origin: "https://other.example" },
    }), context.env);
    assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), "https://beyrate-prod.web.app");
    assert.equal(denied.headers.get("Access-Control-Allow-Origin"), null);
  });

  it("HEADは本文を返さず、ETagを提供する", async () => {
    const context = environment();
    const response = await worker.fetch(new Request("https://worker.example/data/seasons/legacy.json", {
      method: "HEAD",
    }), context.env);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "");
    assert.equal(response.headers.get("ETag"), '"sha-test"');
  });
});
