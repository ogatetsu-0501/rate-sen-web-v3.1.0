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

  it("重複したパーツで不足を見逃さず、再試行でも使用中IDを保持する", async () => {
    const first = { "part-id": "Bl-0001", "type-id": "Bl", "part-name-id": "0001", name: "合成1", enabled: true };
    const last = { ...first, "part-id": "Bl-0002", "part-name-id": "0002", name: "合成2" };
    const config = { ...inputs(), usedPartIds: new Set(["Bl-0002", "Bl-0001"]) };
    const incomplete = { ...parts, parts: [first, first] };
    const complete = { ...parts, parts: [first, last] };
    vi.mocked(loadMasterDraft)
      .mockResolvedValueOnce({ document, value: { kind: "parts", parts: incomplete } })
      .mockResolvedValueOnce({ document, value: { kind: "parts", parts: complete } });
    await expect(restoreSelectedMasterDraft(config)).rejects.toThrow("使用済みパーツが不足");
    await expect(restoreSelectedMasterDraft(config)).resolves.toEqual({ kind: "parts", parts: complete });
    expect([...config.usedPartIds]).toEqual(["Bl-0002", "Bl-0001"]);
  });
});

it("確定選手が変わった場合は画面の「再読み込み」を案内する", async () => {
  vi.mocked(loadMasterDraft).mockResolvedValueOnce({
    document, value: { kind: "player", "base-player-key": "previous-player", player: null },
  });
  await expect(restoreSelectedMasterDraft({ ...inputs(), kind: "player-drafts" }))
    .rejects.toThrow("確定選手情報が変更されています。再読み込みして最新情報を確認してください。");
});
