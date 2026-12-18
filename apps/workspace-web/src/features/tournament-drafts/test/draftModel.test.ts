import { describe, expect, it } from "vitest";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { parseTournamentDraft, resolveDraftWrite, serializeTournamentDraft } from "../draftModel";
import type { TournamentDraftDocument } from "../types";

// 合成の未確定大会を使い、実Firestoreへの接続は行いません。
const bundle = {
  tournament: { "tournament-id": "t-1", "tournament-name": "検証", "participant-ids": [], revision: 1 },
  matches: [],
} as unknown as TournamentBundle;
const draft: TournamentDraftDocument = {
  version: 1, "tournament-id": "t-1", "base-revision": 1,
  "draft-token": "old", "saved-at": "2026-11-25T00:00:00.000Z",
  payload: serializeTournamentDraft(bundle),
};
describe("大会一時保存", () => {
  it("下書きの基準版0と、大会自体の正の編集番号を区別する", () => {
    expect(parseTournamentDraft({ ...draft, "base-revision": 0 }, "t-1").bundle).toEqual(bundle);
    for (const revision of [0, -1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1]) {
      const payload = JSON.stringify({ ...bundle, tournament: { ...bundle.tournament, revision } });
      expect(() => parseTournamentDraft({ ...draft, payload }, "t-1")).toThrow("一時保存内容が不正");
    }
  });
  it("未確定大会を復元し、派生レートは含めない", () => {
    expect(parseTournamentDraft(draft, "t-1").bundle).toEqual(bundle);
    expect(serializeTournamentDraft({ ...bundle, "rating-changes-by-match": {} })).toBe(draft.payload);
  });
  it("異なる大会IDを拒否する", () => {
    expect(() => parseTournamentDraft(draft, "t-2")).toThrow();
  });
  it("同じ内容の再保存は既存トークンを維持する", () => {
    expect(resolveDraftWrite(draft, { ...draft, "draft-token": "new" })).toBe(draft);
  });
  it("別端末の更新を知らずに上書きできない", () => {
    const next = { ...draft, "draft-token": "new", "base-revision": 2 };
    expect(() => resolveDraftWrite(draft, next)).toThrow();
    expect(() => resolveDraftWrite(draft, next, "stale")).toThrow();
    expect(resolveDraftWrite(draft, next, "old")).toBe(next);
  });
  it("別端末が削除した下書きを再作成しない", () => {
    expect(() => resolveDraftWrite(undefined, draft, "old")).toThrow();
    expect(resolveDraftWrite(undefined, draft)).toBe(draft);
  });
});
