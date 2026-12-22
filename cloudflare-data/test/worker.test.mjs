import { hydrateDomainCandidate } from "../legacy/publication-candidate-storage.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import worker from "../legacy/worker.mjs";

/** Google公開鍵を模擬し、署名のあるFirebase IDトークンを生成します。 */
const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicJwk = pair.publicKey.export({ format: "jwk" });
publicJwk.kid = "synthetic-test-key";
publicJwk.alg = "RS256";
publicJwk.use = "sig";

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

function makeToken() {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", kid: publicJwk.kid }));
  const claims = base64url(JSON.stringify({
    iss: "https://securetoken.google.com/beyrate-prod",
    aud: "beyrate-prod",
    sub: "test-admin",
    exp: now + 3600,
    iat: now - 10,
    auth_time: now - 100,
  }));
  const source = `${header}.${claims}`;
  const signature = createSign("RSA-SHA256").update(source).sign(pair.privateKey);
  return `${source}.${base64url(signature)}`;
}

const fixture = {
  version: 1,
  tournament: {
    "tournament-id": "sample",
    "tournament-name": "合成データ",
    "held-on": "2026-11-20",
    "participant-ids": ["0001", "0002"],
    "finalized-at": "2026-11-20T00:00:00Z",
    revision: 1,
  },
  matches: [
    {
      "match-id": "m1",
      "player-1-management-id": "0001",
      "player-2-management-id": "0002",
    },
  ],
  "rating-state": { players: {} },
  statistics: { tournaments: [], months: [], cumulative: { label: "全期間" } },
};

/** ネットワークとR2をメモリ上に模擬し、外部サービスを変更しません。 */
function mockEnvironment(role = "admin") {
  const saved = new Map();
  const env = {
    FIREBASE_PROJECT_ID: "beyrate-prod",
    ALLOWED_ORIGINS: "https://beyrate-admin.pages.dev",
    TOURNAMENT_R2: {
      async put(key, text) { saved.set(key, text); return {}; },
      async get(key) {
        const text = saved.get(key);
        if (!text) return null;
        return { etag: text, async json() { return JSON.parse(text); }, async text() { return text; } };
      },
    },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("googleapis.com/service_accounts/")) {
      return Response.json({ keys: [publicJwk] });
    }
    if (String(url).includes("/control-users/")) {
      return Response.json({ fields: {
        enabled: { booleanValue: true },
        role: { stringValue: role },
      } });
    }
    if (String(url).includes("/private-config/private-data")) {
      return Response.json({ fields: {
        "active-key-id": { stringValue: "test-key" },
        keys: { mapValue: { fields: { "test-key": { stringValue: Buffer.alloc(32, 17).toString("base64") } } } },
      } });
    }
    return new Response(null, { status: 404 });
  };
  return { env, saved, restore() { globalThis.fetch = originalFetch; } };
}

test("未認証ユーザーはR2の書き込みができない", async () => {
  const storage = mockEnvironment();
  try {
    const request = new Request("https://preview.workers.dev/api/preview/snapshots", {
      method: "POST",
      body: JSON.stringify(fixture),
    });
    const response = await worker.fetch(request, storage.env);
    assert.equal(response.status, 401);
    assert.equal(storage.saved.size, 0);
  } finally {
    storage.restore();
  }
});

test("スーパー管理者は合成データを保存でき、統計だけ取得できる", async () => {
  const storage = mockEnvironment("super-admin");
  try {
    const token = makeToken();
    const base = "https://preview.workers.dev/api/preview/snapshots";
    const savedResponse = await worker.fetch(new Request(base, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(fixture),
    }), storage.env);
    assert.equal(savedResponse.status, 201);
    const result = await savedResponse.json();
    assert.match(result.id, /^[0-9a-f-]{36}$/);
    assert.equal(storage.saved.size, 1);
    assert.ok(result["object-key"].startsWith("preview/snapshots/"));

    const statsResponse = await worker.fetch(new Request(
      `${base}/${result.id}/statistics`,
      { headers: { authorization: `Bearer ${token}` } },
    ), storage.env);
    assert.equal(statsResponse.status, 200);
    assert.deepEqual(await statsResponse.json(), fixture.statistics);
  } finally {
    storage.restore();
  }
});

test("偽造IDトークンを拒否する", async () => {
  const storage = mockEnvironment();
  try {
    const token = makeToken();
    const tampered = token.slice(0, -4) + "aaaa";
    const response = await worker.fetch(new Request(
      "https://preview.workers.dev/api/preview/snapshots",
      {
        method: "POST",
        headers: { authorization: `Bearer ${tampered}` },
        body: JSON.stringify(fixture),
      },
    ), storage.env);
    assert.equal(response.status, 401);
    assert.equal(storage.saved.size, 0);
  } finally {
    storage.restore();
  }
});

test("通常管理者は全体公開候補を作成できない", async () => {
  const storage = mockEnvironment();
  try {
    const response = await worker.fetch(new Request("https://preview.workers.dev/api/preview/publications", {
      method: "POST",
      headers: { authorization: "Bearer " + makeToken() },
      body: "{}",
    }), storage.env);
    assert.equal(response.status, 403);
    assert.equal(storage.saved.size, 0);
  } finally {
    storage.restore();
  }
});

test("スーパー管理者は保存済み大会から公開候補を生成できる", async () => {
  const storage = mockEnvironment("super-admin");
  try {
    const headers = { authorization: "Bearer " + makeToken(), "content-type": "application/json" };
    const base = "https://preview.workers.dev/api/preview/";
    const saved = await worker.fetch(new Request(base + "snapshots", {
      method: "POST", headers, body: JSON.stringify(fixture),
    }), storage.env);
    assert.equal(saved.status, 201);
    const { id } = await saved.json();
    const body = JSON.stringify({
      "expected-revision": 0,
      "snapshot-ids": [id],
      masters: {
        players: { players: [{ "player-id": "0001", "public-name": "選手A", "is-active": true, "login-id": "secret" }] },
        "rating-participant-ids": ["0001"],
        parts: { parts: [] },
        notices: { notices: [] },
      },
    });
    const result = await worker.fetch(new Request(base + "publications", {
      method: "POST", headers, body,
    }), storage.env);
    assert.equal(result.status, 201);
    const candidate = await result.json();
    assert.equal(candidate.revision, 1);
    assert.equal(candidate.status, "staged");
    const record = await hydrateDomainCandidate({ async get(key) {
      const text = storage.saved.get(key);
      return text ? { async text() { return text; } } : null;
    } }, JSON.parse(storage.saved.get(candidate["candidate-key"])));
    assert.equal(record["snapshot-ids"].length, 1);
    assert.notEqual(record["snapshot-ids"][0], id);
    const converted = JSON.parse(storage.saved.get("preview/snapshots/" + record["snapshot-ids"][0] + ".json")).snapshot;
    assert.equal(converted.version, 2);
    assert.equal(Object.hasOwn(converted, "rating-state"), false);
    assert.equal(Object.hasOwn(converted, "statistics"), false);
    const players = JSON.parse(record.files["/data/players.json"]).players;
    assert.equal(Object.hasOwn(players[0], "login-id"), false);
    const conflict = await worker.fetch(new Request(base + "publications", {
      method: "POST", headers, body,
    }), storage.env);
    assert.equal(conflict.status, 409);
  } finally {
    storage.restore();
  }
});

test("通常管理者は全体スナップショットを保存できない", async () => {
  const storage = mockEnvironment();
  try {
    const response = await worker.fetch(new Request("https://preview.workers.dev/api/preview/snapshots", {
      method: "POST",
      headers: { authorization: "Bearer " + makeToken() },
      body: JSON.stringify(fixture),
    }), storage.env);
    assert.equal(response.status, 403);
    assert.equal(storage.saved.size, 0);
  } finally {
    storage.restore();
  }
});

test("履歴APIは数字のリビジョンを受け付け、未配信時は409を返す", async () => {
  const storage = mockEnvironment("admin");
  try {
    const response = await worker.fetch(new Request("https://preview.workers.dev/api/preview/rating-history?revision=0", {
      headers: { authorization: "Bearer " + makeToken() },
    }), storage.env);
    assert.equal(response.status, 409);
    assert.equal(storage.saved.size, 0);
  } finally {
    storage.restore();
  }
});

test("通常管理者はお知らせの個別確定APIを呼べない", async () => {
  const storage = mockEnvironment("admin");
  try {
    const response = await worker.fetch(new Request("https://preview.workers.dev/api/preview/publications/notices", {
      method: "POST", headers: { authorization: "Bearer " + makeToken() }, body: "{}",
    }), storage.env);
    assert.equal(response.status, 403);
    assert.equal(storage.saved.size, 0);
  } finally { storage.restore(); }
});

test("存在しない大会申請の計算入力は取得できない", async () => {
  const storage = mockEnvironment("admin");
  try {
    const response = await worker.fetch(new Request("https://preview.workers.dev/api/preview/tournament-proposals/00000000-0000-4000-8000-000000000001/calculation-input", {
      headers: { authorization: "Bearer " + makeToken() },
    }), storage.env);
    assert.equal(response.status, 404);
    assert.equal(storage.saved.size, 0);
  } finally { storage.restore(); }
});


test("大会専用原本を取得できるが、存在しない全体統計は返さない", async () => {
  const storage = mockEnvironment("super-admin");
  try {
    const id = "00000000-0000-4000-8000-000000000001";
    const snapshot = { version: 2, tournament: fixture.tournament, matches: fixture.matches };
    storage.saved.set("preview/snapshots/" + id + ".json", JSON.stringify({ "saved-by-uid": "test-admin", snapshot }));
    const base = "https://preview.workers.dev/api/preview/snapshots/" + id;
    const headers = { authorization: "Bearer " + makeToken() };
    const response = await worker.fetch(new Request(base, { headers }), storage.env);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).snapshot, snapshot);
    const statistics = await worker.fetch(new Request(base + "/statistics", { headers }), storage.env);
    assert.equal(statistics.status, 404);
  } finally {
    storage.restore();
  }
});


test("移行凍結中は旧公開・旧詳細対戦APIを停止する", async () => {
  const env = { STATIC_MIGRATION_FREEZE: "true" };
  for (const path of ["/api/preview/publications/deploy", "/api/preview/snapshots", "/api/preview/battle-analysis/batches"]) {
    const result = await worker.fetch(new Request("https://preview.example.com" + path, { method: "POST" }), env);
    assert.equal(result.status, 409);
  }
  const health = await worker.fetch(new Request("https://preview.example.com/api/health"), env);
  assert.equal(health.status, 200);
});

test("旧詳細対戦の投稿とインポートは凍結フラグに頼らず書き込みを拒否する", async () => {
  const env = {
    BATTLE_ANALYSIS_R2: {
      async put() { assert.fail("廃止済みR2へ書き込まないこと"); },
    },
  };
  for (const suffix of ["", "/import"]) {
    const url = "https://preview.example.com/api/preview/battle-analysis/batches" + suffix;
    const request = () => new Request(url, { method: "POST" });
    assert.equal((await worker.fetch(request(), env)).status, 410);
    assert.equal((await worker.fetch(request(), { ...env, STATIC_MIGRATION_FREEZE: "true" })).status, 409);
  }
});

test("認証設定APIは移行完了フラグと旧経路停止が揃うまで拒否する", async () => {
  const storage = mockEnvironment("super-admin");
  try {
    const url = "https://preview.workers.dev/api/preview/static/players/0001/auth?revision=1";
    for (const flags of [{}, { STATIC_PLAYER_AUTH_ENABLED: "true" }, { STATIC_MIGRATION_FREEZE: "true" }]) {
      for (const method of ["GET", "POST"]) {
        const response = await worker.fetch(new Request(url, {
          method, headers: { authorization: "Bearer " + makeToken() },
        }), Object.assign({}, storage.env, flags));
        assert.equal(response.status, 409);
        assert.match((await response.json()).error, /有効化/);
      }
    }
    assert.equal(storage.saved.size, 0);
  } finally { storage.restore(); }
});
