import { describe, expect, it } from "vitest";
import type { PlayerRecord } from "@shared/types";
import { joinAdminAuthPlayers } from "../adminAuthPlayers";
import type { AdminAuthDocument } from "../types";

const date = "2026-11-01T00:00:00Z";
function player(id: string): PlayerRecord {
  return { "management-id": id, "player-name": "公開済み選手" + id, "created-by-uid": "owner",
    "login-id": "stale", "firebase-uid": "old", "is-login-enabled": true,
    "is-anonymous": false, "is-active": true, "is-rating-participant": true,
    "created-at": date, "updated-at": date };
}
function link(id: string, uid = "current", loginId = "shared", enabled = true): AdminAuthDocument {
  return { id, data: { "management-id": id, "firebase-uid": uid, "login-id": loginId,
    "is-login-enabled": enabled, "player-name": "古い名前" } };
}
const account = { id: "current", data: { "player-id": "0001", enabled: true } };

describe("管理者候補の認証情報合成", () => {
  it("表示名はStatic Assets、UIDとログイン設定はFirestoreを使用する", () => {
    const result = joinAdminAuthPlayers({ players: [player("0001"), player("0002")],
      links: [link("0001"), link("0002")], accounts: [account] });
    expect(result).toEqual(["0001", "0002"].map(id => ({ ...player(id),
      "login-id": "shared", "firebase-uid": "current", "is-login-enabled": true })));
  });
  it("認証未作成・無効アカウント・代表選手不一致は候補から除外できる状態にする", () => {
    for (const accounts of [[], [{ id: "current", data: { "player-id": "0001", enabled: false } }],
      [{ id: "current", data: { "player-id": "missing", enabled: true } }]]) {
      const result = joinAdminAuthPlayers({ players: [player("0001"), player("0002")], links: [link("0001")], accounts });
      expect(result.map(item => item["is-login-enabled"])).toEqual([false, false]);
      expect(result[1]["firebase-uid"]).toBe("");
      expect(result[1]["login-id"]).toBe("");
    }
  });
  it("無効な選手の共有UIDを保持し、未公開選手を表示しない", () => {
    const result = joinAdminAuthPlayers({ players: [player("0001")],
      links: [link("0001", "current", "shared", false), link("0002")], accounts: [account] });
    expect(result).toHaveLength(1);
    expect(result[0]["firebase-uid"]).toBe("current");
    expect(result[0]["is-login-enabled"]).toBe(false);
  });
  it("別UIDへの共有ID紐付けや別ログインIDへの同一UID紐付けは拒否する", () => {
    for (const second of [link("0002", "other"), link("0002", "current", "other")]) {
      expect(() => joinAdminAuthPlayers({ players: [player("0001")], links: [link("0001"), second], accounts: [account] }))
        .toThrow("共有ログイン");
    }
  });
});
