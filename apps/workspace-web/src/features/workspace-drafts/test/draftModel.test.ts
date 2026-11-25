import { describe, expect, it } from "vitest";
import type { PlayerRecord } from "@shared/types";
import { draftCleanupDecision, draftPlayerRecord, parseMasterDraft, playerDraftBaseKey, resolveDraftWrite, serializeDraft } from "../draftModel";
import type { MasterDraftDocument } from "../types";

const player: PlayerRecord = {
  "management-id": "p1", "player-name": "検証", "login-id": "", "firebase-uid": "",
  "is-anonymous": false, "is-active": true, "is-rating-participant": true, "is-login-enabled": true,
  "created-at": "", "updated-at": "", "created-by-uid": "admin",
};
const doc: MasterDraftDocument = {
  version: 1, "record-id": "p1", "base-revision": 1, "draft-token": "old",
  "saved-at": "2026-11-25T00:00:00.000Z",
  payload: serializeDraft({ kind: "player", "base-player-key": "", player: draftPlayerRecord(player) }),
};
describe("共通一時保存", () => {
  it("許可項目だけ保存し資格情報を除外する", () => {
    expect(draftPlayerRecord({ ...player, password: "secret" } as PlayerRecord)).toEqual(player);
    expect(parseMasterDraft(doc, "p1", "player-drafts").value).toEqual({ kind: "player", "base-player-key": "", player });
  });
  it("確定選手の変更を区別する", () => {
    expect(playerDraftBaseKey(player)).not.toBe(playerDraftBaseKey({ ...player, "player-name": "変更" }));
  });
  it("種類・IDの不一致を拒否し削除予定を復元する", () => {
    expect(() => parseMasterDraft(doc, "p1", "notice-drafts")).toThrow();
    expect(() => parseMasterDraft(doc, "p2", "player-drafts")).toThrow();
    const deleted = { ...doc, payload: serializeDraft({ kind: "player", "base-player-key": "", player: null }) };
    expect(parseMasterDraft(deleted, "p1", "player-drafts").value).toEqual({ kind: "player", "base-player-key": "", player: null });
  });
  it("パーツ・お知らせを検証する", () => {
    const parts = { version: 1, "updated-at": "", categories: [], parts: [] };
    expect(parseMasterDraft({ ...doc, "record-id": "master", payload: serializeDraft({ kind: "parts", parts }) }, "master", "parts-drafts").value).toEqual({ kind: "parts", parts });
    const notice = { "notice-id": "p1", "published-on": "2026-11-25", title: "検証", url: "", "created-at": "", "updated-at": "" };
    expect(parseMasterDraft({ ...doc, payload: serializeDraft({ kind: "notice", notice }) }, "p1", "notice-drafts").value).toEqual({ kind: "notice", notice });
  });
  it("確定後は同じ保存内容だけを削除対象にする", () => {
    expect(draftCleanupDecision(doc, "p1", doc)).toBe("deleted");
    expect(draftCleanupDecision(undefined, "p1", doc)).toBe("missing");
    expect(draftCleanupDecision({ ...doc, "draft-token": "new" }, "p1", doc)).toBe("changed");
    expect(draftCleanupDecision({ ...doc, payload: "new" }, "p1", doc)).toBe("changed");
    expect(draftCleanupDecision({ ...doc, "base-revision": 2 }, "p1", doc)).toBe("changed");
    expect(draftCleanupDecision({ ...doc, "saved-at": "2026-11-26T00:00:00.000Z" }, "p1", doc)).toBe("changed");
    expect(draftCleanupDecision({}, "p1", doc)).toBe("changed");
  });
  it("古いトークンと容量超過を拒否する", () => {
    const changed = { ...doc, payload: "new", "draft-token": "new" };
    expect(() => resolveDraftWrite(doc, changed, "stale")).toThrow();
    expect(resolveDraftWrite(doc, changed, "old")).toBe(changed);
    expect(() => serializeDraft("あ".repeat(240_000))).toThrow();
  });
});
