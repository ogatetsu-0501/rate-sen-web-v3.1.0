import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadActiveWorkspaceDraft, transitionPublicationLock } from "@workspace/features/workspace-drafts/firestoreDrafts";
import type { DraftCleanupInput } from "@workspace/features/workspace-drafts/types";
import { releasePublicationReservation, releaseUncommittedPublicationDraft } from "../publicationCleanup";
import { releaseStaticReservation } from "../staticPublicationClient";

vi.mock("@workspace/features/workspace-drafts/firestoreDrafts", () => ({
  loadActiveWorkspaceDraft: vi.fn(), transitionPublicationLock: vi.fn(),
}));
vi.mock("../staticPublicationClient", () => ({ releaseStaticReservation: vi.fn() }));

const lock: DraftCleanupInput = {
  uid: "admin", collection: "tournament-drafts", id: "t1",
  expected: { version: 1, "base-revision": 1, "draft-token": "fixture", payload: "{}", "saved-at": "" },
};

describe("大会・マスター公開の失敗時に残すもの", () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it("確定開始済みのロックと、取得していないロックには触れない", async () => {
    const view = { onActiveDraft: vi.fn(), onStatus: vi.fn() };
    await releaseUncommittedPublicationDraft({ ...view, lock, hasCommitStarted: true });
    await releaseUncommittedPublicationDraft({ ...view, lock: undefined, hasCommitStarted: false });
    expect(transitionPublicationLock).not.toHaveBeenCalled();
    expect(loadActiveWorkspaceDraft).not.toHaveBeenCalled();
  });

  it("確定前なら取得したロックだけを解除し、最新の下書きを読む", async () => {
    vi.mocked(transitionPublicationLock).mockResolvedValue(true);
    const onActiveDraft = vi.fn();
    await releaseUncommittedPublicationDraft({ lock, hasCommitStarted: false, onActiveDraft, onStatus: vi.fn() });
    expect(transitionPublicationLock).toHaveBeenCalledWith(lock, "release");
    expect(loadActiveWorkspaceDraft).toHaveBeenCalledWith("admin");
    expect(onActiveDraft).toHaveBeenCalledOnce();
  });

  it("確定前の解除に失敗した場合は、下書き保持と再読込を案内する", async () => {
    vi.mocked(transitionPublicationLock).mockRejectedValue(new Error("fixture failure"));
    const onStatus = vi.fn();
    await releaseUncommittedPublicationDraft({ lock, hasCommitStarted: false, onActiveDraft: vi.fn(), onStatus });
    expect(onStatus).toHaveBeenCalledWith(expect.stringContaining("一時保存を保持"));
    expect(loadActiveWorkspaceDraft).not.toHaveBeenCalled();
  });

  it("保存済みの予約だけ解除し、通信エラーで公開結果を上書きしない", async () => {
    const url = "https://fixture.invalid";
    await releasePublicationReservation(url, "login");
    expect(releaseStaticReservation).not.toHaveBeenCalled();
    vi.mocked(releaseStaticReservation).mockRejectedValue(new Error("offline fixture"));
    await expect(releasePublicationReservation(url, "login", "held")).resolves.toBeUndefined();
    expect(releaseStaticReservation).toHaveBeenCalledWith(url, "login", "held");
  });
});
