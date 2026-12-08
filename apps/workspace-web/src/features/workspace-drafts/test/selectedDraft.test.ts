import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { loadMasterDraft } from "../firestoreDrafts";
import { restoreSelectedMasterDraft } from "../restoreSelectedMasterDraft";
import { assertSelectedDraft } from "../selectedDraft";
import type { MasterDraftDocument } from "../types";

vi.mock("../firestoreDrafts", () => ({ loadMasterDraft: vi.fn() }));
vi.mock("@workspace/lib/workspaceWorkerClient", () => ({ recalculateWorkspaceInWorker: vi.fn() }));

const document: MasterDraftDocument = {
  version: 1, "record-id": "master", "base-revision": 4,
  "draft-token": "current", payload: "{}", "saved-at": "",
};
const data: WorkspaceData = {
  players: [], tournaments: [], notices: [], "rating-state": null, "cloudflare-preview-revision": 4,
};
const parts = { version: 1, "updated-at": "", categories: [], parts: [] };
function inputs() {
  return {
    access: { uid: "operator", role: "super-admin" as const },
    kind: "parts-drafts" as const, summary: { id: "master", token: "current" },
    data, committedPlayers: [], protectedPlayerIds: new Set<string>(), usedPartIds: new Set<string>(),
    loadConfirmedPlayers: vi.fn(async () => []), assertConfirmedRevision: vi.fn(async () => {}),
  };
}

describe("一覧で選んだ下書きの復元", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(loadMasterDraft).mockResolvedValue({ document, value: { kind: "parts", parts } });
  });

  it("別端末の更新を公開版照合より先に検出し、どちらも一致した場合だけ通す", () => {
    expect(() => assertSelectedDraft(document, { token: "old" }, 5)).toThrow("別端末で一時保存が更新");
    expect(() => assertSelectedDraft(document, { token: "current" }, 5)).toThrow("公開リビジョンの異なる");
    expect(() => assertSelectedDraft(document, { token: "current" }, 4)).not.toThrow();
  });

  it("現在使われているパーツを欠く下書きを適用しない", async () => {
    await expect(restoreSelectedMasterDraft({ ...inputs(), usedPartIds: new Set(["part-in-use"]) }))
      .rejects.toThrow("使用済みパーツが不足");
  });

  it("版とトークンが一致するパーツ下書きを返し、選手原本を取得しない", async () => {
    const config = inputs();
    await expect(restoreSelectedMasterDraft(config)).resolves.toEqual({ kind: "parts", parts });
    expect(loadMasterDraft).toHaveBeenCalledWith("operator", "parts-drafts", "master");
    expect(config.loadConfirmedPlayers).not.toHaveBeenCalled();
  });
});
