import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import { restoreSelectedTournamentDraft } from "../restoreSelectedTournamentDraft";
import type { StoredTournamentDraft } from "../types";

const { readDraft, recalculate } = vi.hoisted(() => ({ readDraft: vi.fn(), recalculate: vi.fn() }));
vi.mock("../firestoreDrafts", () => ({ loadTournamentDraft: readDraft }));
vi.mock("@workspace/lib/workspaceWorkerClient", () => ({ recalculateWorkspaceInWorker: recalculate }));

function bundle(id: string, name: string): TournamentBundle {
  return {
    tournament: {
      "tournament-id": id, "tournament-name": name, "held-on": "2026-12-01",
      "participant-ids": [], "preliminary-league-count": 1, "preliminary-match-count": 1,
      "finals-advance-mode": "standard", "preliminary-groups": {}, "group-janken-orders": {},
      "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "", "placement-player-ids": [],
      "bey-entries": {}, "finalized-at": "", "created-at": "", "updated-at": "", revision: 1,
    },
    matches: [],
  };
}

const summary = { id: "fixture-tournament", token: "fixture-token" };
const original = bundle(summary.id, "公開版");
const draft: StoredTournamentDraft = {
  document: {
    version: 1, "tournament-id": summary.id, "base-revision": 5, "draft-token": summary.token,
    "saved-at": "", payload: "fixture",
  },
  bundle: bundle(summary.id, "下書き"),
};
const other = bundle("fixture-other", "別大会");
const data: WorkspaceData = {
  tournaments: [other, original], players: [], notices: [], "rating-state": null, "cloudflare-preview-revision": 5,
};

function input() {
  return {
    uid: "fixture-manager", summary, data,
    assertCanEditTournament: vi.fn(),
    replaceTournamentBundle: vi.fn((workspace: WorkspaceData, replacement: TournamentBundle) => ({
      ...workspace, tournaments: [other, replacement],
    })),
  };
}

describe("選んだ大会下書きの復元準備", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    readDraft.mockResolvedValue(draft);
    recalculate.mockImplementation(async (workspace: WorkspaceData) => workspace);
  });

  it("既存大会と下書きの両方の編集可否を確認後、置換と再計算をする", async () => {
    const options = input();
    const result = await restoreSelectedTournamentDraft(options);
    expect(readDraft).toHaveBeenCalledExactlyOnceWith(options.uid, summary.id);
    expect(options.assertCanEditTournament.mock.calls).toEqual([[draft.bundle.tournament], [original.tournament]]);
    expect(options.replaceTournamentBundle).toHaveBeenCalledExactlyOnceWith(data, draft.bundle);
    expect(recalculate).toHaveBeenCalledExactlyOnceWith({ ...data, tournaments: [other, draft.bundle] });
    expect(result.tournaments).toEqual([other, draft.bundle]);
    expect(data.tournaments).toEqual([other, original]);
  });

  it("一覧にまだない大会は先頭に追加し、既存大会をそのまま保持する", async () => {
    const options = { ...input(), data: { ...data, tournaments: [other] } };
    const result = await restoreSelectedTournamentDraft(options);
    expect(options.assertCanEditTournament).toHaveBeenCalledExactlyOnceWith(draft.bundle.tournament);
    expect(options.replaceTournamentBundle).not.toHaveBeenCalled();
    expect(result.tournaments).toEqual([draft.bundle, other]);
  });

  it.each([
    [{ "draft-token": "fixture-newer" }, "別端末で一時保存が更新されました"],
    [{ "base-revision": 4 }, "公開リビジョンの異なる一時保存"],
  ] as const)("選んだトークンまたは版が違う場合に再計算しない (%o)", async (changed, message) => {
    const options = input();
    readDraft.mockResolvedValueOnce({ ...draft, document: { ...draft.document, ...changed } });
    await expect(restoreSelectedTournamentDraft(options)).rejects.toThrow(message);
    expect(options.assertCanEditTournament).not.toHaveBeenCalled();
    expect(recalculate).not.toHaveBeenCalled();
  });

  it.each([draft.bundle.tournament, original.tournament])("どちらかの編集可否確認が失敗すれば置換しない ($tournament-name)", async (blocked) => {
    const options = input();
    options.assertCanEditTournament.mockImplementation((tournament) => {
      if (tournament === blocked) throw new Error("編集できません");
    });
    await expect(restoreSelectedTournamentDraft(options)).rejects.toThrow("編集できません");
    expect(options.replaceTournamentBundle).not.toHaveBeenCalled();
    expect(recalculate).not.toHaveBeenCalled();
  });

  it("再計算エラーを隠さず、入力を変更しない", async () => {
    const options = input();
    recalculate.mockRejectedValueOnce(new Error("合成の再計算エラー"));
    await expect(restoreSelectedTournamentDraft(options)).rejects.toThrow("合成の再計算エラー");
    expect(options.data.tournaments).toEqual([other, original]);
  });
});
