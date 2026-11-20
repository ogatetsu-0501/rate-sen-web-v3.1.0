import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import worker from "../worker.mjs";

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
      async put(key, text) { saved.set(key, text); },
      async get(key) {
        const text = saved.get(key);
        if (!text) return null;
        return { async json() { return JSON.parse(text); } };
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

test("管理者は合成データを保存でき、統計だけ取得できる", async () => {
  const storage = mockEnvironment();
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
