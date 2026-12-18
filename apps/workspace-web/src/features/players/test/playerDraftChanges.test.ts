import { describe, expect, it } from "vitest";
import type { PlayerRecord, WorkspaceAccess } from "@shared/types";
import {
  applyPlayerDraftEdit, assertCanApplyPlayerChanges, prepareOwnedPlayerDraft, preparePlayerDraftDeletion,
} from "../playerDraftChanges";

const access: WorkspaceAccess = { uid: "admin", role: "admin" };
const superAdmin: WorkspaceAccess = { uid: "super", role: "super-admin" };
const player: PlayerRecord = {
  "management-id": "p2", "player-name": "参加者", "is-anonymous": false, "login-id": "",
  "firebase-uid": "", "is-active": true, "is-rating-participant": true, "is-login-enabled": false,
  "created-at": "", "updated-at": "",
};

describe("選手下書きの所有者と削除保護", () => {
  it("既存選手の作成者を維持し、別の管理者が書き換えられない", () => {
    const owned = { ...player, "created-by-uid": "admin" };
    const edited = { ...player, "created-by-uid": "different" };
    expect(prepareOwnedPlayerDraft(access, [owned], edited).ownedPlayer["created-by-uid"]).toBe("admin");
    expect(() => prepareOwnedPlayerDraft(access, [edited], owned)).toThrow("編集権限がありません");
    expect(prepareOwnedPlayerDraft(superAdmin, [player], edited).ownedPlayer["created-by-uid"]).toBeUndefined();
  });

  it("新規選手だけを現在の作成者に紐付け、一覧をID順にする", () => {
    const existing = { ...player, "management-id": "p3" };
    const { ownedPlayer } = prepareOwnedPlayerDraft(access, [existing], player);
    expect(ownedPlayer["created-by-uid"]).toBe("admin");
    expect(applyPlayerDraftEdit([existing], ownedPlayer, false).map(item => item["management-id"])).toEqual(["p2", "p3"]);
  });

  it("参加履歴とログイン登録がある選手を削除予定にできない", () => {
    const options = {
      access: superAdmin, playerId: "p2", players: [player], committedPlayers: [player],
      protectedPlayerIds: new Set(["p2"]),
    };
    expect(preparePlayerDraftDeletion(options)).toEqual({ error: expect.stringContaining("参加履歴") });
    expect(preparePlayerDraftDeletion({
      ...options, protectedPlayerIds: new Set<string>(), players: [{ ...player, "firebase-uid": "fixture" }],
    })).toEqual({ error: expect.stringContaining("アカウント発行済み") });
    expect(() => assertCanApplyPlayerChanges(access, [], [player], ["p2"])).toThrow("編集権限がありません");
  });
});
