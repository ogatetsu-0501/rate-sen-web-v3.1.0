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
