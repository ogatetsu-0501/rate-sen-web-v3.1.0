import { webcrypto } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayerRecord } from "@shared/types";
import { assertDraftRebase, draftTargetKey, draftCleanupDecision, draftPlayerRecord, parseMasterDraft, playerDraftBaseKey, resolveDraftWrite, serializeDraft } from "../draftModel";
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
  it("初期状態を表す基準版0を復元でき、数値形式は従来のまま", () => {
    expect(parseMasterDraft({ ...doc, "base-revision": 0 }, "p1", "player-drafts").document["base-revision"]).toBe(0);
    for (const revision of [-1, 1.5, "0", Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => parseMasterDraft({ ...doc, "base-revision": revision }, "p1", "player-drafts")).toThrow("一時保存情報が不正");
    }
  });
  it("許可項目だけ保存し資格情報を除外する", () => {
    expect(draftPlayerRecord({ ...player, password: "secret" } as PlayerRecord)).toEqual(player);
    expect(parseMasterDraft(doc, "p1", "player-drafts").value).toEqual({ kind: "player", "base-player-key": "", player });
  });
  it("確定選手の名前が変わると下書きの基準キーも変わる", () => {
    expect(playerDraftBaseKey(player)).not.toBe(playerDraftBaseKey({ ...player, "player-name": "変更" }));
  });
  it("種類・IDの不一致を拒否し削除予定を復元する", () => {
    expect(() => parseMasterDraft(doc, "p1", "notice-drafts")).toThrow();
    expect(() => parseMasterDraft(doc, "p2", "player-drafts")).toThrow();
    const deleted = { ...doc, payload: serializeDraft({ kind: "player", "base-player-key": "", player: null }) };
    expect(parseMasterDraft(deleted, "p1", "player-drafts").value).toEqual({ kind: "player", "base-player-key": "", player: null });
  });
  it("新規選手の空の基準キーを保持し、選手本体のnullだけを削除予定として復元する", () => {
    const baseKey = playerDraftBaseKey(undefined);
    expect(baseKey).toBe("");
    const value = { kind: "player", "base-player-key": baseKey, player: null };
    const payload = serializeDraft(value);
    expect(parseMasterDraft({ ...doc, payload }, "p1", "player-drafts").value).toStrictEqual(value);
  });
  it.each([
    { label: "選手本体の欠落", baseKey: "", record: undefined },
    { label: "選手本体の空文字", baseKey: "", record: "" },
    { label: "基準キーの欠落", baseKey: undefined, record: null },
    { label: "基準キーのnull", baseKey: null, record: null },
  ])("$label は選手の削除予定として復元しない", ({ baseKey, record }) => {
    const payload = JSON.stringify({ kind: "player", "base-player-key": baseKey, player: record });
    expect(() => parseMasterDraft({ ...doc, payload }, "p1", "player-drafts")).toThrow("一時保存内容が不正");
  });
  it("お知らせの明示的なnullを削除予定として復元する", () => {
    const value = { kind: "notice", notice: null } as const;
    const deleted = { ...doc, payload: serializeDraft(value) };
    expect(parseMasterDraft(deleted, "p1", "notice-drafts").value).toStrictEqual(value);
  });
  it.each([undefined, ""])("お知らせの欠落・空文字を削除予定とみなさない (notice: %j)", notice => {
    // undefined は JSON 保存時に項目ごと省略される。
    const payload = JSON.stringify({ kind: "notice", notice });
    expect(() => parseMasterDraft({ ...doc, payload }, "p1", "notice-drafts")).toThrow("一時保存内容が不正");
  });
  it("パーツとお知らせの下書きを保存した内容どおりに復元する", () => {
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


describe("公開競合後の基準更新", () => {
  const key = "a".repeat(64);
  const active = { "draft-kind": "notice-drafts" as const, "target-id": "p1",
    document: { ...doc, "base-target-key": key } };
  it("別の対象の公開で全体番号だけ進んだ場合は更新できる", () => {
    expect(() => assertDraftRebase({ draft: active, revision: 2, targetKey: key })).not.toThrow();
  });
  it("同じ対象の変更、比較値のない旧下書き、確定開始済みは拒否する", () => {
    expect(() => assertDraftRebase({ draft: active, revision: 2, targetKey: "b".repeat(64) })).toThrow();
    expect(() => assertDraftRebase({ draft: { ...active, document: doc }, revision: 2, targetKey: key })).toThrow();
    expect(() => assertDraftRebase({ draft: { ...active, "is-publishing": true }, revision: 2, targetKey: key })).toThrow();
    expect(() => assertDraftRebase({ draft: active, revision: 0, targetKey: key })).toThrow();
  });
  it("選手は既存の確定原本比較を使い、ID衝突を拒否する", () => {
    const playerDraft = { ...active, "draft-kind": "player-drafts" as const, document: doc };
    expect(() => assertDraftRebase({ draft: playerDraft, revision: 2, isPlayerBaseMatching: true })).not.toThrow();
    expect(() => assertDraftRebase({ draft: playerDraft, revision: 2, isPlayerBaseMatching: false })).toThrow();
  });
  it("比較値が異なる下書きは同一内容として扱わない", () => {
    const next = { ...doc, "base-target-key": key, "draft-token": "new" };
    expect(resolveDraftWrite(doc, next, "old")).toBe(next);
    expect(draftCleanupDecision(next, "p1", { ...next, "base-target-key": "b".repeat(64) })).toBe("changed");
  });
});


describe("公開対象の比較キー", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("お知らせの対象外変更を無視し、同じ対象の変更を検出する", async () => {
    vi.stubGlobal("crypto", webcrypto);
    const notice = { "notice-id": "n1", "published-on": "2026-11-26", title: "元の本文", url: "", "created-at": "", "updated-at": "" };
    const base = { revision: 1, data: { tournaments: [], notices: [notice] },
      parts: { version: 1 as const, "updated-at": "", categories: [], parts: [] } };
    const key = await draftTargetKey({ kind: "notice-drafts", id: "n1", base });
    const unrelated = { ...base, revision: 2, data: { tournaments: [], notices: [notice, { ...notice, "notice-id": "n2" }] } };
    const changed = { ...base, revision: 2, data: { tournaments: [], notices: [{ ...notice, title: "別の本文" }] } };
    expect(await draftTargetKey({ kind: "notice-drafts", id: "n1", base: unrelated })).toBe(key);
    expect(await draftTargetKey({ kind: "notice-drafts", id: "n1", base: changed })).not.toBe(key);
  });
});
