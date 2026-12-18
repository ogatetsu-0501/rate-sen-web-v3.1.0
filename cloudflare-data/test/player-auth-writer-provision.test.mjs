import test from "node:test";
import assert from "node:assert/strict";
import { createWriterCredentials, validateWriterCredentials, writerSecretValues, provisionWriter, WRITER_CREDENTIAL_CONTEXT } from "../auth/player-auth-writer-provision.mjs";
import { parseWriterProvisionArguments } from "../player-auth-writer-provision-cli.mjs";
import { saveMigrationBackup, decryptMigrationBackup } from "../migration/player-auth-migration-backup.mjs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const apiKey = "test-api-key-0123456789012345";
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");

async function setup() {
  const credentials = createWriterCredentials(apiKey);
  const keys = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
  jwk.kid = "test";
  const state = { user: null, calls: [], validPassword: true };
  const operations = {
    async assertIsolated() { state.calls.push("isolation"); },
    auth: {
      async getUsers() { return { users: state.user ? [structuredClone(state.user)] : [] }; },
      async createUser(input) {
        state.calls.push("create");
        assert.equal(input.password, credentials.password);
        state.user = { uid: input.uid, email: input.email, disabled: false };
      },
      async setCustomUserClaims(uid, claims) {
        state.calls.push("claim");
        assert.equal(uid, credentials.uid);
        state.user.customClaims = claims;
      },
    },
  };
  const fetcher = async (url, options) => {
    if (url.includes("/jwk/")) return Response.json({ keys: [jwk] });
    assert.ok(url.startsWith("https://identitytoolkit.googleapis.com/"));
    state.calls.push("signin");
    const input = JSON.parse(options.body);
    assert.equal(input.password, credentials.password);
    if (!state.validPassword) return new Response(null, { status: 400 });
    const now = Math.floor(Date.now() / 1000);
    const claims = { sub: credentials.uid, email: credentials.email, aud: credentials.projectId,
      iss: "https://securetoken.google.com/" + credentials.projectId,
      exp: now + 3600, iat: now, auth_time: now, ...state.user.customClaims };
    const source = encode({ alg: "RS256", kid: "test" }) + "." + encode(claims);
    const signature = Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keys.privateKey, new TextEncoder().encode(source))).toString("base64url");
    return Response.json({ idToken: source + "." + signature, localId: credentials.uid });
  };
  return { credentials, state, operations, fetcher };
}

test("暗号化保存する資格情報はランダム生成し、移行バックアップとは異なる用途で照合する", async () => {
  const first = createWriterCredentials(apiKey);
  const second = createWriterCredentials(apiKey);
  assert.notEqual(first.uid, second.uid);
  assert.notEqual(first.password, second.password);
  assert.deepEqual(Object.keys(writerSecretValues(first)).sort(), ["PLAYER_AUTH_WRITER_API_KEY", "PLAYER_AUTH_WRITER_EMAIL",
    "PLAYER_AUTH_WRITER_PASSWORD", "PLAYER_AUTH_WRITER_UID"]);
  assert.throws(() => validateWriterCredentials({ ...first, projectId: "other" }));
  const dir = await mkdtemp(join(tmpdir(), "auth-writer-"));
  try {
    const path = join(dir, "encrypted.json");
    const key = Buffer.alloc(32, 7);
    await saveMigrationBackup(path, key, first, WRITER_CREDENTIAL_CONTEXT);
    const text = await readFile(path, "utf8");
    assert.ok(!text.includes(first.password));
    assert.deepEqual(decryptMigrationBackup(text, key, WRITER_CREDENTIAL_CONTEXT), first);
    assert.throws(() => decryptMigrationBackup(text, key));
    await assert.rejects(() => saveMigrationBackup(path, key, second, WRITER_CREDENTIAL_CONTEXT), { code: "EEXIST" });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("専用Authを1回だけ発行し、所有確認後にクレームを設定して再検証する", async () => {
  const { credentials, state, operations, fetcher } = await setup();
  const result = await provisionWriter(credentials, operations, "provision", fetcher);
  assert.equal(result.status, "verified");
  assert.equal(result["writer-uid"], credentials.uid);
  assert.ok(!JSON.stringify(result).includes(credentials.password));
  assert.deepEqual(state.calls, ["isolation", "create", "signin", "isolation", "claim", "signin", "isolation"]);
  await provisionWriter(credentials, operations, "provision", fetcher);
  await provisionWriter(credentials, operations, "verify", fetcher);
  assert.equal(state.calls.filter(call => call === "create").length, 1);
  assert.equal(state.calls.filter(call => call === "claim").length, 1);
});

test("作成済みでクレーム未設定のアカウントは同じ資格情報でのみ再開する", async () => {
  const { credentials, state, operations, fetcher } = await setup();
  state.user = { uid: credentials.uid, email: credentials.email, disabled: false };
  state.validPassword = false;
  await assert.rejects(() => provisionWriter(credentials, operations, "provision", fetcher));
  assert.ok(!state.calls.includes("claim"));
  state.validPassword = true;
  await assert.rejects(() => provisionWriter(credentials, operations, "verify", fetcher));
  assert.ok(!state.calls.includes("claim"));
  await provisionWriter(credentials, operations, "provision", fetcher);
  assert.ok(state.calls.includes("claim"));
  assert.ok(!state.calls.includes("create"));
});

test("UID競合・既存クレーム・一般アカウントへの紐付けを拒否する", async () => {
  for (const change of [
    fixture => { fixture.state.user = { uid: "other", email: fixture.credentials.email, disabled: false }; },
    fixture => { fixture.state.user = { uid: fixture.credentials.uid, email: fixture.credentials.email, disabled: true }; },
    fixture => { fixture.state.user = { uid: fixture.credentials.uid, email: fixture.credentials.email, disabled: false, customClaims: { admin: true } }; },
    fixture => { fixture.operations.assertIsolated = async () => { throw new Error("linked"); }; },
  ]) {
    const fixture = await setup();
    change(fixture);
    await assert.rejects(() => provisionWriter(fixture.credentials, fixture.operations, "provision", fixture.fetcher));
    assert.ok(!fixture.state.calls.includes("create"));
    assert.ok(!fixture.state.calls.includes("claim"));
  }
});

test("明示確認のない実行とverifyによる新規発行を拒否する", async () => {
  assert.equal(parseWriterProvisionArguments(["prepare", "api", "credentials", "key", "PREPARE_PLAYER_AUTH_WRITER"]).action, "prepare");
  assert.throws(() => parseWriterProvisionArguments(["provision", "account", "sdk", "credentials", "key", "VERIFY_PLAYER_AUTH_WRITER"]));
  const { credentials, state, operations, fetcher } = await setup();
  await assert.rejects(() => provisionWriter(credentials, operations, "verify", fetcher));
  assert.ok(!state.calls.includes("create"));
});
