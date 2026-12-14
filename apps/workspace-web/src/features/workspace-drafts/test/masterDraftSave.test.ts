import { beforeEach, expect, expectTypeOf, it, vi } from "vitest";
import { saveMasterDraft } from "../firestoreDrafts";
import type { MasterDraftInput, MasterDraftValue } from "../types";

const db = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock("firebase/firestore", () => ({
  doc: () => ({ firestore: {} }),
  runTransaction: (_database: unknown, callback: (transaction: typeof db) => unknown) => callback(db),
}));
vi.mock("@workspace/lib/firebase/clients", () => ({
  getWorkspaceFirebaseClients: () => ({ auth: { currentUser: { uid: "synthetic-admin" } }, database: {} }),
}));

beforeEach(() => {
  vi.resetAllMocks();
  db.get.mockResolvedValue({ exists: () => false });
});

it("下書きの保存先を引数で別指定できない", () => {
  expectTypeOf<Extract<keyof MasterDraftInput, "collection">>().toEqualTypeOf<never>();
});

const cases = [
  { collection: "player-drafts", id: "synthetic-player", value: { kind: "player", "base-player-key": "", player: null } },
  { collection: "notice-drafts", id: "synthetic-notice", value: { kind: "notice", notice: null } },
  { collection: "parts-drafts", id: "master", value: { kind: "parts", parts: {
    version: 1, "updated-at": "2026-12-09T00:00:00Z", categories: [], parts: [],
  } } },
] satisfies { collection: string; id: string; value: MasterDraftValue }[];

it.each(cases)("$collection に既存形式で保存する", async ({ collection, id, value }) => {
  const document = await saveMasterDraft({ uid: "synthetic-admin", baseRevision: 2, id, value });
  expect(document["record-id"]).toBe(id);
  expect(document["base-revision"]).toBe(2);
  expect(document.payload).toBe(JSON.stringify(value));
  expect(db.set).toHaveBeenCalledExactlyOnceWith(expect.any(Object), {
    "draft-kind": collection, "target-id": id, document, "is-publishing": false,
  });
});

const noticeInput = {
  uid: "synthetic-admin", baseRevision: 2, id: "synthetic-notice",
  value: { kind: "notice", notice: null },
} satisfies MasterDraftInput;

async function useSavedNotice() {
  const existing = await saveMasterDraft(noticeInput);
  db.set.mockClear();
  db.get.mockResolvedValue({
    exists: () => true,
    data: () => ({ "draft-kind": "notice-drafts", "target-id": noticeInput.id, document: existing }),
  });
  return existing;
}

it("同じ内容の通常保存は古いトークンでも既存値を返し、書き込まない", async () => {
  const existing = await useSavedNotice();
  const result = await saveMasterDraft({ ...noticeInput, expectedToken: "previous-token" });
  expect(result).toBe(existing);
  expect(db.set).not.toHaveBeenCalled();
});

it.each([undefined, "previous-token"])("同じ内容でも公開予約には現行トークンを要求する (%s)", async expectedToken => {
  await useSavedNotice();
  await expect(saveMasterDraft({ ...noticeInput, expectedToken, isPublishing: true }))
    .rejects.toThrow("一時保存が更新されています。再読み込みしてください。");
  expect(db.set).not.toHaveBeenCalled();
});

it("公開予約では同じ内容でも現行トークンを更新し、新しいロックを保存する", async () => {
  const existing = await useSavedNotice();
  const result = await saveMasterDraft({ ...noticeInput, expectedToken: existing["draft-token"], isPublishing: true });
  expect(result.payload).toBe(existing.payload);
  expect(result["draft-token"]).not.toBe(existing["draft-token"]);
  expect(db.set).toHaveBeenCalledExactlyOnceWith(expect.any(Object), {
    "draft-kind": "notice-drafts", "target-id": noticeInput.id, document: result,
    "is-publishing": true, "commit-started": false,
  });
});

it.each([false, true])("変更した内容は古いトークンで保存しない (公開予約: %s)", async isPublishing => {
  await useSavedNotice();
  await expect(saveMasterDraft({ ...noticeInput, baseRevision: 3, expectedToken: "previous-token", isPublishing }))
    .rejects.toThrow("別端末の一時保存があります。復元してから再度保存してください。");
  expect(db.set).not.toHaveBeenCalled();
});

it.each([false, true])("削除された下書きは古いトークンで再作成しない (公開予約: %s)", async isPublishing => {
  await expect(saveMasterDraft({ ...noticeInput, expectedToken: "deleted-token", isPublishing }))
    .rejects.toThrow("一時保存が削除されています。最新の公開情報を確認してください。");
  expect(db.set).not.toHaveBeenCalled();
});
