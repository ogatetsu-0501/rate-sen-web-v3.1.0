import { describe, expect, it } from "vitest";
import { planInitialPasswordLinks } from "../initialPasswordLinkPlan";
import type { InitialPasswordLinkInput, InitialPasswordPlayerLink } from "../types";

const timestamp = "2026-11-01T00:00:00Z";
const uid = "uid";
const loginId = "shared";

// 表示名がない認証専用レコードでも初回設定・再試行が可能です。
function player(id: string, firebaseUid = "", enabled = true): InitialPasswordPlayerLink {
  return { id, data: { "management-id": id, "login-id": loginId,
    "firebase-uid": firebaseUid, "is-login-enabled": enabled } };
}
function plan(players: InitialPasswordPlayerLink[], account?: InitialPasswordLinkInput["account"]) {
  return planInitialPasswordLinks({ loginId, uid, players, account, timestamp });
}

describe("初回パスワードの認証紐付け", () => {
  it("有効な共有選手のみ同じUIDへ紐付け、初回だけ代表選手を選ぶ", () => {
    expect(plan([player("0002"), player("0001"), player("0003", "", false)])).toEqual({
      playerIdsToLink: ["0002", "0001"],
      accountToCreate: { "player-id": "0001", enabled: true, "updated-at": timestamp },
    });
  });
  it("既存アカウントの代表選手IDを維持し、未紐付けの選手だけを追加する", () => {
    const account = { "player-id": "0002", enabled: true, "updated-at": "original" };
    expect(plan([player("0001"), player("0002", uid, false), player("0003", uid)], account)).toEqual({
      playerIdsToLink: ["0001"],
    });
    expect(account["updated-at"]).toBe("original");
  });
  it("確定済みの再試行では何も更新しない", () => {
    expect(plan([player("0001", uid), player("0002", uid)], { "player-id": "0002", enabled: true })).toEqual({
      playerIdsToLink: [],
    });
  });
  it("無効アカウント・代表IDの不一致を復旧処理で上書きしない", () => {
    const players = [player("0001", uid), player("0002")];
    expect(() => plan(players, { "player-id": "0001", enabled: false })).toThrow("現在無効");
    expect(() => plan(players, { "player-id": "0002", enabled: true })).toThrow("一致しません");
    expect(() => plan(players, { "player-id": "missing", enabled: true })).toThrow("一致しません");
  });
  it("無効選手を含め別UIDへの紐付け衝突を拒否する", () => {
    expect(() => plan([player("0001"), player("0002", "other", false)])).toThrow("別のログインアカウント");
  });
  it("対象なし・全員無効・選手ID不一致・読み取り後の削除を拒否する", () => {
    expect(() => plan([])).toThrow("対象ではありません");
    expect(() => plan([player("0001", "", false)])).toThrow("対象ではありません");
    expect(() => plan([{ id: "0001", data: player("0002").data }])).toThrow("変更されています");
    expect(() => plan([{ id: "0001", data: undefined }])).toThrow("変更されています");
  });
});
