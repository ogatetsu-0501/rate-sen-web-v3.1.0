import { describe, expect, it } from "vitest";
import type { PlayerRecord } from "@shared/types";
import { workspacePlayer } from "@workspace/test/fixtures/workspacePlayer";
import { dirtyPlayerIds, mergeCommittedAuthFields } from "../playerWorkspaceSync";

function player(id: string, overrides: Partial<PlayerRecord> = {}): PlayerRecord {
  return workspacePlayer(id, "選手" + id, { "is-login-enabled": true, ...overrides });
}

describe("端末の選手下書きと確定情報の照合", () => {
  it("追加・削除・編集だけを検出し、更新日時のみの差分は除外する", () => {
    const before = [player("01"), player("02"), player("03")];
    const after = [player("04"), player("02", { "player-name": "編集済み" }), player("01", { "updated-at": "updated" })];
    expect(dirtyPlayerIds(after, before)).toEqual(["02", "03", "04"]);
  });

  it("確定済みの所有者とFirebase UIDを優先し、選手名の下書きを維持する", () => {
    const draft = player("02", { "created-by-uid": "local", "firebase-uid": "local", "player-name": "下書きの名前" });
    const committed = player("02", { "created-by-uid": "confirmed", "firebase-uid": "confirmed" });
    const merged = mergeCommittedAuthFields([draft], [committed, player("01")]);
    expect(merged.map((item) => item["management-id"])).toEqual(["01", "02"]);
    expect(merged[1]).toMatchObject({
      "created-by-uid": "confirmed", "firebase-uid": "confirmed", "player-name": "下書きの名前",
    });
    expect(draft["created-by-uid"]).toBe("local");
  });

  it("確定選手のログインが有効でも端末下書きで明示した無効を維持し、変更として検出する", () => {
    const committed = player("01", { "is-login-enabled": true });
    const draft = { ...committed, "is-login-enabled": false };
    const merged = mergeCommittedAuthFields([draft], [committed]);
    expect(merged).toEqual([draft]);
    expect(dirtyPlayerIds(merged, [committed])).toEqual(["01"]);
  });

  it("旧端末下書きの未指定フラグと明示的な無効化を区別する", () => {
    const legacyNew = player("01");
    const legacyExisting = player("02");
    for (const draft of [legacyNew, legacyExisting]) {
      Reflect.deleteProperty(draft, "is-rating-participant");
      Reflect.deleteProperty(draft, "is-login-enabled");
    }
    const disabled = player("03", { "is-rating-participant": false, "is-login-enabled": false });
    const committed = player("02", { "is-login-enabled": false });
    const merged = mergeCommittedAuthFields([legacyNew, legacyExisting, disabled], [committed]);
    expect(merged.map(item => [item["management-id"], item["is-rating-participant"], item["is-login-enabled"]]))
      .toEqual([["01", true, true], ["02", true, false], ["03", false, false]]);
  });
});
