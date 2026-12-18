import test from "node:test";
import assert from "node:assert/strict";
import { decodeSdkPlayer } from "../official-static-migration-cli.mjs";
import { decodePlayer, buildStaticDisplayPlayerMaster, ADMIN_PLAYERS_PATH } from "../players/static-player-master.mjs";
import { openAdminAsset } from "../admin/static-admin-crypto.mjs";

const date = "2026-11-01T00:00:00Z";
const original = { "management-id": "0001", "player-name": "匿名者の実名",
  "is-anonymous": true, "created-at": date, "updated-at": date, "user-id": "legacy-login" };
const keys = { "active-key-id": "admin", keys: { admin: Buffer.alloc(32, 1).toString("base64") } };

test("旧ログイン設定に欠損があっても表示原本を取得し、認証項目を保存しない", async () => {
  const before = structuredClone(original);
  const player = decodeSdkPlayer({ id: "0001", data: () => original });
  assert.deepEqual(player, { "management-id": "0001", "player-name": "匿名者の実名",
    "is-anonymous": true, "is-active": true, "is-rating-participant": true, "created-at": date, "updated-at": date });
  assert.deepEqual(original, before);
  const publicData = { players: [{ "player-id": "0001", "public-name": "ユーザー001", "is-active": true }] };
  const calculation = [{ "management-id": "0001", "created-at": date, "is-rating-participant": true }];
  const encrypted = await buildStaticDisplayPlayerMaster(publicData, calculation, [player], keys);
  assert.deepEqual(await openAdminAsset(ADMIN_PLAYERS_PATH, encrypted, keys), { version: 2, players: [player] });
  await assert.rejects(() => buildStaticDisplayPlayerMaster(publicData, calculation, [original], keys), /表示原本/);
});

test("表示項目の不正は引き続き拒否し、既存認証デコーダの検証も緩和しない", () => {
  assert.throws(() => decodeSdkPlayer({ id: "0002", data: () => original }), /ID/);
  assert.throws(() => decodeSdkPlayer({ id: "0001", data: () => ({ ...original, "is-active": "true" }) }), /設定項目/);
  const fields = Object.fromEntries(Object.entries(original).map(([field, value]) => [field,
    typeof value === "boolean" ? { booleanValue: value } : { stringValue: value }]));
  assert.throws(() => decodePlayer({ name: "players/0001", fields }), /ログイン設定に旧形式/);
});
