import { describe, expect, it } from "vitest";
import type { PlayerRecord } from "@shared/types";
import { dirtyPlayerIds, mergeCommittedAuthFields } from "../playerWorkspaceSync";

function player(id: string, overrides: Partial<PlayerRecord> = {}): PlayerRecord {
  return {
    "management-id": id, "player-name": "選手" + id, "is-anonymous": false,
    "login-id": "", "firebase-uid": "", "is-active": true, "is-rating-participant": true,
    "is-login-enabled": true, "created-at": "", "updated-at": "",
    ...overrides,
  };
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
});
