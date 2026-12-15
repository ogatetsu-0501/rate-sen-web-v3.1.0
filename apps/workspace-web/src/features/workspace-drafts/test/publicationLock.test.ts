import { beforeEach, expect, expectTypeOf, it, vi } from "vitest";
import { deleteMatchingWorkspaceDraft, transitionPublicationLock } from "../firestoreDrafts";
import type { ActiveWorkspaceDraft, DraftCleanupInput } from "../types";

const db = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), delete: vi.fn() }));
vi.mock("firebase/firestore", () => ({
  doc: () => ({ firestore: {} }),
  runTransaction: (_database: unknown, callback: (transaction: typeof db) => Promise<unknown>) => callback(db),
}));
vi.mock("@workspace/lib/firebase/clients", () => ({
  getWorkspaceFirebaseClients: () => ({ auth: { currentUser: { uid: "synthetic-admin" } }, database: {} }),
}));

const input: DraftCleanupInput = {
  uid: "synthetic-admin", collection: "tournament-drafts", id: "test-tournament",
  expected: {
    version: 1, "base-revision": 2, "draft-token": "test-draft-token",
    "saved-at": "2026-12-09T00:00:00Z", payload: "{}",
  },
};

function prepare(overrides: Partial<ActiveWorkspaceDraft> = {}) {
  const record: ActiveWorkspaceDraft = {
    "draft-kind": input.collection, "target-id": input.id, document: input.expected,
    "is-publishing": true, "commit-started": false, ...overrides,
  };
  db.get.mockResolvedValue({ exists: () => true, data: () => record });
}

beforeEach(() => {
  vi.resetAllMocks();
  prepare();
});

it("確定だけに公開申請IDの指定を要求する", () => {
  expectTypeOf<Parameters<typeof transitionPublicationLock>>().toEqualTypeOf<
    [DraftCleanupInput, "commit", string] | [DraftCleanupInput, "release"]
  >();
});

it("確定開始時は同じロックに公開申請IDを保存する", async () => {
  await expect(transitionPublicationLock(input, "commit", "test-proposal")).resolves.toBe(true);
  expect(db.update).toHaveBeenCalledExactlyOnceWith(expect.any(Object), {
    "commit-started": true, "proposal-id": "test-proposal",
  });
});

it("公開申請IDが空なら確定開始を書かない", async () => {
  await expect(transitionPublicationLock(input, "commit", "")).rejects.toThrow("公開申請IDがありません。");
  expect(db.update).not.toHaveBeenCalled();
});

it("確定前のロックだけを解除する", async () => {
  await expect(transitionPublicationLock(input, "release")).resolves.toBe(true);
  expect(db.update).toHaveBeenCalledExactlyOnceWith(expect.any(Object), { "is-publishing": false });
});

it("確定開始済みまたは別の下書きのロックは変更しない", async () => {
  prepare({ "commit-started": true, "proposal-id": "test-proposal" });
  await expect(transitionPublicationLock(input, "release")).resolves.toBe(false);
  prepare({ document: { ...input.expected, "draft-token": "different-draft-token" } });
  await expect(transitionPublicationLock(input, "commit", "test-proposal")).resolves.toBe(false);
  expect(db.update).not.toHaveBeenCalled();
});

it.each([true, false, undefined])(
  "旧下書きは確定開始フラグが未設定ならロックを更新しない (公開中: %s)",
  async (isPublishing) => {
    const draft: ActiveWorkspaceDraft = {
      "draft-kind": input.collection,
      "target-id": input.id,
      document: input.expected,
      ...(isPublishing === undefined ? {} : { "is-publishing": isPublishing }),
    };
    db.get.mockResolvedValue({ exists: () => true, data: () => draft });
    await expect(transitionPublicationLock(input, "commit", "test-proposal")).resolves.toBe(false);
    await expect(transitionPublicationLock(input, "release")).resolves.toBe(false);
    expect(db.update).not.toHaveBeenCalled();
  },
);

it("公開中は通常破棄を拒み、確定後の片付けでも一致した下書きだけを削除する", async () => {
  await expect(deleteMatchingWorkspaceDraft(input)).resolves.toBe("changed");
  const cleanup = { ...input, allowPublishing: true };
  for (const change of [
    { "draft-token": "new-token" }, { "base-revision": 3 }, { "base-target-key": "a".repeat(64) },
    { payload: "new" }, { "saved-at": "2026-12-10T00:00:00Z" },
  ]) {
    prepare({ document: { ...input.expected, ...change } });
    await expect(deleteMatchingWorkspaceDraft(cleanup)).resolves.toBe("changed");
  }
  prepare({ "target-id": "other" });
  await expect(deleteMatchingWorkspaceDraft(cleanup)).resolves.toBe("changed");
  prepare({ "draft-kind": "parts-drafts" });
  await expect(deleteMatchingWorkspaceDraft(cleanup)).resolves.toBe("changed");
  db.get.mockResolvedValueOnce({ exists: () => false });
  await expect(deleteMatchingWorkspaceDraft(cleanup)).resolves.toBe("missing");
  expect(db.delete).not.toHaveBeenCalled();
  prepare({ "commit-started": true, "proposal-id": "test-proposal" });
  await expect(deleteMatchingWorkspaceDraft(cleanup)).resolves.toBe("deleted");
  expect(db.delete).toHaveBeenCalledExactlyOnceWith(expect.any(Object));
  expect(db.update).not.toHaveBeenCalled();
});
