import test from "node:test";
import assert from "node:assert/strict";
import { ADMIN_PLAYERS_PATH, loadMigrationPlayers, buildStaticPlayerMaster, readStaticAdminPlayers, loadStaticPlayerDraft, matchesStaticPlayerBase, toStaticDisplayPlayer, loadStaticPlayerOriginals } from "../static-player-master.mjs";
import { openAdminAsset, sealAdminAsset } from "../../admin/static-admin-crypto.mjs";
import { prepareStaticCatalog } from "../../storage/static-data-catalog.mjs";

import { PublicationRequestError } from "../../publication/publication-errors.mjs";
import { respondWorkerError } from "../../routes/worker-http.mjs";

const keys = { "active-key-id": "admin", keys: { admin: Buffer.alloc(32, 11).toString("base64") } };
const owner = { uid: "owner", role: "admin" };
const superAdmin = { uid: "super", role: "super-admin" };
const players = [
  { "management-id": "0001", "created-by-uid": "owner", "player-name": "匿名者の本名",
    "is-anonymous": true, "login-id": "secret-login", "firebase-uid": "private-uid",
    "is-active": true, "is-rating-participant": true, "is-login-enabled": true,
    "created-at": "2026-11-01T00:00:00Z", "updated-at": "2026-11-01T00:00:00Z" },
  { "management-id": "0002", "created-by-uid": "other", "player-name": "公開選手",
    "is-anonymous": false, "login-id": "other-login", "firebase-uid": "other-uid",
    "is-active": false, "is-rating-participant": false, "is-login-enabled": false,
    "created-at": "2026-11-01T00:00:00Z", "updated-at": "2026-11-01T00:00:00Z" },
];
const publicData = { version: 1, players: [
  { "player-id": "0001", "public-name": "ユーザー001", "is-active": true },
  { "player-id": "0002", "public-name": "公開選手", "is-active": false },
] };
const calculation = players.map(player => ({
  "management-id": player["management-id"], "created-at": player["created-at"],
  "is-rating-participant": player["is-rating-participant"],
}));

// REST APIで返るFirestore値を再現し、外部サービスを変更しません。
function firestoreDocument(player) {
  return { name: "projects/test/databases/(default)/documents/players/" + player["management-id"],
    fields: Object.fromEntries(Object.entries(player).map(([key, value]) => [key,
      typeof value === "boolean" ? { booleanValue: value } : { stringValue: value }])) };
}

test("スーパー管理者のみ全選手をページ取得でき、必要項目だけ要求する", async () => {
  let calls = 0;
  const fetcher = async (url, options) => {
    const parsed = new URL(url);
    assert.equal(parsed.hostname, "firestore.googleapis.com");
    assert.equal(options.headers.authorization, "Bearer token");
    assert.equal(options.redirect, "error");
    assert.ok(parsed.searchParams.getAll("mask.fieldPaths").includes("`player-name`"));
    assert.equal(parsed.searchParams.get("pageToken"), calls ? "next" : null);
    const document = firestoreDocument(players[calls++]);
    return Response.json({ documents: [document], ...(calls === 1 ? { nextPageToken: "next" } : {}) });
  };
  await assert.rejects(() => loadMigrationPlayers(owner, "token", "test", fetcher), { status: 403 });
  assert.equal(calls, 0);
  assert.deepEqual(await loadMigrationPlayers(superAdmin, "token", "test", fetcher), players);
  assert.equal(calls, 2);
});

test("ログイン設定の欠損と旧user-idだけの紐付けは移行前に停止する", async () => {
  const missing = firestoreDocument(players[0]);
  delete missing.fields["is-login-enabled"];
  const legacy = firestoreDocument(players[0]);
  legacy.fields["user-id"] = legacy.fields["login-id"];
  delete legacy.fields["login-id"];
  for (const document of [missing, legacy]) {
    await assert.rejects(() => loadMigrationPlayers(superAdmin, "token", "test",
      async () => Response.json({ documents: [document] })), /認証原本を確認/);
  }
  // ログイン未発行の旧選手はこれまでの既定値を維持します。
  const unissued = firestoreDocument({ ...players[0], "login-id": "", "firebase-uid": "" });
  delete unissued.fields["is-login-enabled"];
  const result = await loadMigrationPlayers(superAdmin, "token", "test",
    async () => Response.json({ documents: [unissued] }));
  assert.equal(result[0]["is-login-enabled"], true);
});

test("共有ログインのUID衝突はページをまたいでも拒否する", async () => {
  const first = firestoreDocument(players[0]);
  const second = firestoreDocument({ ...players[1], "login-id": players[0]["login-id"] });
  let calls = 0;
  await assert.rejects(() => loadMigrationPlayers(superAdmin, "token", "test", async () => {
    calls++;
    return calls === 1 ? Response.json({ documents: [first], nextPageToken: "next" })
      : Response.json({ documents: [second] });
  }), /複数のFirebase UID/);
  assert.equal(calls, 2);
});

test("匿名者の本名は管理専用暗号文、認証属性は暗号文にも保持しない", async () => {
  const text = await buildStaticPlayerMaster(publicData, calculation, players, keys);
  assert.equal(text.includes("匿名者の本名"), false);
  assert.equal(text.includes("secret-login"), false);
  assert.equal(text.includes("private-uid"), false);
  const displayPlayers = players.map(toStaticDisplayPlayer);
  const compatiblePlayers = displayPlayers.map(player => ({ ...player, "login-id": "", "firebase-uid": "", "is-login-enabled": true }));
  const decrypted = await openAdminAsset(ADMIN_PLAYERS_PATH, text, keys);
  assert.deepEqual(decrypted, { version: 2, players: displayPlayers });
  for (const player of decrypted.players) {
    for (const field of ["login-id", "firebase-uid", "is-login-enabled"]) assert.ok(!Object.hasOwn(player, field));
  }
  const files = { [ADMIN_PLAYERS_PATH]: text, "/data/players.json": JSON.stringify(publicData) };
  const prepared = await prepareStaticCatalog(undefined, undefined, 1, files);
  const assets = { async fetch(request) {
    const path = new URL(request.url).pathname;
    assert.ok(Object.hasOwn(files, path));
    return new Response(files[path]);
  } };
  const result = await readStaticAdminPlayers(assets, prepared.catalog, owner, keys);
  assert.deepEqual(result[0], compatiblePlayers[0]);
  assert.equal(result[1]["player-name"], "公開選手");
  assert.equal(Object.hasOwn(result[1], "login-id"), false);
  assert.equal(Object.hasOwn(result[1], "firebase-uid"), false);
  assert.deepEqual(await readStaticAdminPlayers(assets, prepared.catalog, superAdmin, keys), compatiblePlayers);
  await assert.rejects(() => readStaticAdminPlayers(assets, prepared.catalog, { uid: "owner", role: "user" }, keys), { status: 403 });
  // 同一カタログでも公開名と管理原本が食い違う場合は復元しません。
  const inconsistent = structuredClone(publicData);
  inconsistent.players[0]["public-name"] = "別名";
  files["/data/players.json"] = JSON.stringify(inconsistent);
  const changed = await prepareStaticCatalog(undefined, undefined, 1, files);
  await assert.rejects(() => readStaticAdminPlayers(assets, changed.catalog, owner, keys), /一致/);
});

test("管理選手一覧の二つの配信読み取りだけを固定案内にしHTTP分類を維持する", async () => {
  const text = await buildStaticPlayerMaster(publicData, calculation, players, keys);
  const files = { [ADMIN_PLAYERS_PATH]: text, "/data/players.json": JSON.stringify(publicData) };
  const { catalog } = await prepareStaticCatalog(undefined, undefined, 1, files);
  const request = new Request("https://fixture.invalid/api/preview/static/players?revision=1");
  let calls = 0;

  for (const [failedPath, reason, status, message] of [
    [ADMIN_PLAYERS_PATH, new TypeError("synthetic dependency issue"), 401, "確定選手一覧を読み取れません。"],
    ["/data/players.json", new Error("合成設定が不足しています"), 400, "確定選手一覧を読み取れません。"],
    [ADMIN_PLAYERS_PATH, new PublicationRequestError("既存の合成業務エラー", 409), 409, "既存の合成業務エラー"],
  ]) {
    const assets = { async fetch(req) {
      calls++;
      const path = new URL(req.url).pathname;
      if (path === failedPath) throw reason;
      return new Response(files[path]);
    } };
    const response = await readStaticAdminPlayers(assets, catalog, owner, keys).catch(error => respondWorkerError(request, {}, error));
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { error: message });
  }
  assert.equal(calls, 4);
  const forbiddenAssets = { async fetch() { assert.fail("権限のない利用者では配信先を呼ばない"); } };
  await assert.rejects(readStaticAdminPlayers(forbiddenAssets, catalog, { ...owner, role: "user" }, keys), { status: 403 });
});

test("未公開の追加・匿名名不一致・計算属性変更を拒否する", async () => {
  const extra = { ...players[0], "management-id": "0003" };
  await assert.rejects(() => buildStaticPlayerMaster(publicData, calculation, players.concat(extra), keys), /一致/);
  const leaked = structuredClone(publicData);
  leaked.players[0]["public-name"] = players[0]["player-name"];
  await assert.rejects(() => buildStaticPlayerMaster(leaked, calculation, players, keys), /一致/);
  const changed = structuredClone(calculation);
  changed[0]["is-rating-participant"] = false;
  await assert.rejects(() => buildStaticPlayerMaster(publicData, changed, players, keys), /一致/);
});

test("不正な選手文書・重複ページ・欠損した日時は移行を止める", async () => {
  const wrong = firestoreDocument(players[0]);
  wrong.name = wrong.name.replace("0001", "0009");
  await assert.rejects(() => loadMigrationPlayers(superAdmin, "token", "test", async () => Response.json({ documents: [wrong] })), /ID/);
  const missing = firestoreDocument(players[0]);
  delete missing.fields["created-at"];
  await assert.rejects(() => loadMigrationPlayers(superAdmin, "token", "test", async () => Response.json({ documents: [missing] })), /必須項目/);
  const repeated = async () => Response.json({ documents: [firestoreDocument(players[0])], nextPageToken: "same" });
  await assert.rejects(() => loadMigrationPlayers(superAdmin, "token", "test", repeated), /重複/);
});


const token = "00000000-0000-4000-8000-000000000031";
const baseKey = JSON.stringify(players[0]);
const changed = { ...players[0], "player-name": "変更後の本名" };

// Firestore RESTの固定下書き形式を再現します。playersコレクションを読み書きしません。
function lockedDraft() {
  return {
    name: "projects/test/databases/(default)/documents/workspace-drafts/owner",
    fields: {
      "draft-kind": { stringValue: "player-drafts" },
      "target-id": { stringValue: "0001" },
      "is-publishing": { booleanValue: true },
      "commit-started": { booleanValue: true },
      "proposal-id": { stringValue: token },
      document: { mapValue: { fields: {
        version: { integerValue: "1" },
        "record-id": { stringValue: "0001" },
        "base-revision": { integerValue: "7" },
        "draft-token": { stringValue: token },
        "saved-at": { stringValue: "2026-11-01T00:00:00Z" },
        payload: { stringValue: JSON.stringify({ kind: "player", "base-player-key": baseKey, player: changed }) },
      } } },
    },
  };
}

test("本人の固定済み下書きだけGETし、選手原本をFirestoreに保存しない", async () => {
  let calls = 0;
  const fetcher = async (url, options) => {
    calls++;
    assert.equal(url, "https://firestore.googleapis.com/v1/projects/test/databases/(default)/documents/workspace-drafts/owner");
    assert.equal(options.method ?? "GET", "GET");
    assert.equal(options.headers.authorization, "Bearer firebase-token");
    assert.equal(options.redirect, "error");
    assert.equal(Object.hasOwn(options, "body"), false);
    return Response.json(lockedDraft());
  };
  const result = await loadStaticPlayerDraft(owner, "firebase-token", "test", "0001", token, 8, fetcher);
  assert.deepEqual(result, { player: changed, token, "base-player-key": baseKey });
  await assert.rejects(() => loadStaticPlayerDraft({ uid: "owner", role: "user" }, "firebase-token", "test", "0001", token, 8, fetcher), { status: 400 });
  assert.equal(calls, 1);
});

test("固定前・他人の下書き・対象不一致・未来の基準版・トークン不一致を拒否する", async () => {
  const mutations = [
    value => { value.fields["is-publishing"].booleanValue = false; },
    value => { value.fields["commit-started"].booleanValue = false; },
    value => { value.name = value.name.replace("/owner", "/other"); },
    value => { value.fields["target-id"].stringValue = "0002"; },
    value => { value.fields["draft-kind"].stringValue = "notice-drafts"; },
    value => { value.fields["proposal-id"].stringValue = "other"; },
    value => { value.fields.document.mapValue.fields["draft-token"].stringValue = "other"; },
    value => { value.fields.document.mapValue.fields["record-id"].stringValue = "0002"; },
    value => { value.fields.document.mapValue.fields["base-revision"].integerValue = "9"; },
  ];
  for (const mutate of mutations) {
    const value = lockedDraft();
    mutate(value);
    await assert.rejects(() => loadStaticPlayerDraft(owner, "token", "test", "0001", token, 8,
      async () => Response.json(value)), { status: 409 });
  }
});

test("不正な選手データ・削除・余計な項目を含む下書きを拒否する", async () => {
  for (const player of [null, { ...changed, "management-id": "0002" }, { ...changed, "is-active": "true" }, { ...changed, password: "secret" }]) {
    const value = lockedDraft();
    value.fields.document.mapValue.fields.payload.stringValue = JSON.stringify({ kind: "player", "base-player-key": baseKey, player });
    await assert.rejects(() => loadStaticPlayerDraft(owner, "token", "test", "0001", token, 8,
      async () => Response.json(value)), { status: 400 });
  }
});

test("保存時の全項目を比較し、キー順の差だけは許容する", () => {
  const reversed = Object.fromEntries(Object.entries(players[0]).reverse());
  assert.equal(matchesStaticPlayerBase(players[0], JSON.stringify(reversed)), true);
  assert.equal(matchesStaticPlayerBase(players[0], JSON.stringify({ ...players[0], "player-name": "旧名" })), false);
  assert.equal(matchesStaticPlayerBase(players[0], ""), false);
  assert.equal(matchesStaticPlayerBase(undefined, ""), true);
  assert.equal(matchesStaticPlayerBase(undefined, baseKey), false);
  assert.equal(matchesStaticPlayerBase(players[0], "{"), false);
});

test("旧v1を読み取れるが、再生成すると認証属性を保存しないv2に変わる", async () => {
  const text = await sealAdminAsset(ADMIN_PLAYERS_PATH, { version: 1, players }, keys);
  const prepared = await prepareStaticCatalog(undefined, undefined, 1, { [ADMIN_PLAYERS_PATH]: text });
  const assets = { async fetch() { return new Response(text); } };
  const originals = await loadStaticPlayerOriginals(assets, prepared.catalog, keys);
  assert.deepEqual(originals, players);
  const next = await buildStaticPlayerMaster(publicData, calculation, originals, keys);
  assert.deepEqual(await openAdminAsset(ADMIN_PLAYERS_PATH, next, keys), { version: 2, players: players.map(toStaticDisplayPlayer) });
});

test("v2原本に認証属性や未知のフィールドが混入していれば拒否する", async () => {
  for (const field of ["login-id", "firebase-uid", "is-login-enabled", "unknown"]) {
    const player = { ...toStaticDisplayPlayer(players[0]), [field]: "unexpected" };
    const text = await sealAdminAsset(ADMIN_PLAYERS_PATH, { version: 2, players: [player] }, keys);
    const prepared = await prepareStaticCatalog(undefined, undefined, 1, { [ADMIN_PLAYERS_PATH]: text });
    await assert.rejects(() => loadStaticPlayerOriginals({ async fetch() { return new Response(text); } }, prepared.catalog, keys), /不正/);
  }
});

test("専用削除APIは固定されたnull下書きだけを取得する", async () => {
  const value = lockedDraft();
  value.fields.document.mapValue.fields.payload.stringValue = JSON.stringify({ kind: "player", "base-player-key": baseKey, player: null });
  const read = async () => Response.json(value);
  assert.deepEqual(await loadStaticPlayerDraft(owner, "token", "test", "0001", token, 8, read, true),
    { player: null, token, "base-player-key": baseKey });
  await assert.rejects(() => loadStaticPlayerDraft(owner, "token", "test", "0001", token, 8, async () => Response.json(lockedDraft()), true), { status: 400 });
});
