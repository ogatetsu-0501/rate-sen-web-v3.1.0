import { describe, expect, it } from "vitest";
import type { ActiveWorkspaceDraft, DraftCollection } from "@workspace/features/workspace-drafts/types";
import { workspaceDraftControls } from "../draftControls";

function draft(kind: DraftCollection, publishing = false, started = false): ActiveWorkspaceDraft {
  return {
    "draft-kind": kind,
    "target-id": "target-1",
    "is-publishing": publishing,
    "commit-started": started,
    document: { version: 1, "base-revision": 1, "draft-token": "fixture", "saved-at": "", payload: "{}" },
  };
}

describe("管理画面の下書き操作", () => {
  it("旧版ではCloudflare専用の下書き制御を使わない", () => {
    expect(workspaceDraftControls(draft("tournament-drafts", true, true), "players", false, true))
      .toEqual({ activeDraft: undefined, canPublishMaster: false, canRecoverTournament: false, isLockedPage: false });
  });

  it("マスター公開の権限を下書きの種類ごとに維持する", () => {
    expect(workspaceDraftControls(draft("player-drafts"), "players", true, false).canPublishMaster).toBe(true);
    for (const kind of ["parts-drafts", "notice-drafts"] as const) {
      expect(workspaceDraftControls(draft(kind), "export", true, false).canPublishMaster).toBe(false);
      expect(workspaceDraftControls(draft(kind), "export", true, true).canPublishMaster).toBe(true);
    }
  });

  it("出力と下書き対象のタブはロックせず、関係のないタブをロックする", () => {
    const current = draft("notice-drafts");
    expect(workspaceDraftControls(current, "export", true, true).isLockedPage).toBe(false);
    expect(workspaceDraftControls(current, "notices", true, true).isLockedPage).toBe(false);
    expect(workspaceDraftControls(current, "players", true, true).isLockedPage).toBe(true);
    expect(workspaceDraftControls(undefined, "players", true, true).isLockedPage).toBe(false);
  });

  it("着手済みの大会公開だけを再試行できる", () => {
    expect(workspaceDraftControls(draft("tournament-drafts", true, true), "tournaments", true, false).canRecoverTournament).toBe(true);
    expect(workspaceDraftControls(draft("tournament-drafts", true), "tournaments", true, true).canRecoverTournament).toBe(false);
    expect(workspaceDraftControls(draft("tournament-drafts", false, true), "tournaments", true, true).canRecoverTournament).toBe(false);
  });
});
