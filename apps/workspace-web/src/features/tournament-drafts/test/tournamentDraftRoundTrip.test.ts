import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRELIMINARY_ROUND } from "@shared/constants";
import { replaceTournamentBundle } from "@workspace/app/workspaceModel";
import { recalculateWorkspaceRating } from "@workspace/features/rating/ratingWorkspace";
import type { ActiveWorkspaceDraft } from "@workspace/features/workspace-drafts/types";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import { saveTournamentDraft } from "../firestoreDrafts";
import { restoreSelectedTournamentDraft } from "../restoreSelectedTournamentDraft";

const storage = vi.hoisted(() => ({
  record: undefined as ActiveWorkspaceDraft | undefined,
  read: vi.fn(),
  write: vi.fn(),
  calculate: vi.fn(),
}));
const uid = "synthetic-admin";

vi.mock("firebase/firestore", () => ({
  doc: () => ({ firestore: {} }),
  getDocFromServer: storage.read,
  runTransaction: (_database: unknown, callback: (transaction: { get: () => unknown; set: typeof storage.write }) => Promise<unknown>) => callback({
    get: () => snapshot(),
    set: storage.write,
  }),
}));
vi.mock("@workspace/lib/firebase/clients", () => ({
  getWorkspaceFirebaseClients: () => ({ auth: { currentUser: { uid } }, database: {} }),
}));
// Worker transport is mocked; the actual rating implementation still runs.
vi.mock("@workspace/lib/workspaceWorkerClient", () => ({ recalculateWorkspaceInWorker: storage.calculate }));

function snapshot() {
  const document = structuredClone(storage.record);
  return { exists: () => document !== undefined, data: () => document };
}

function fixture() {
  const id = "synthetic-cup";
  const timestamp = "2026-12-01T00:00:00Z";
  const draft: TournamentBundle = {
    tournament: {
      "tournament-id": id, "tournament-name": "下書き大会", "held-on": "2026-12-01",
      "participant-ids": ["9001", "9002"], "preliminary-league-count": 1,
      "preliminary-match-count": 1, "finals-advance-mode": "standard",
      "preliminary-groups": { A: ["9001", "9002"] }, "group-janken-orders": {},
      "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "",
      "placement-player-ids": [], "bey-entries": {}, "finalized-at": "",
      "created-at": timestamp, "updated-at": timestamp, revision: 1,
    },
    matches: [{
      "match-id": "synthetic-match", "player-1-management-id": "9001", "player-2-management-id": "9002",
      "player-1-score": 4, "player-2-score": 0, "round-name": PRELIMINARY_ROUND, "group-name": "A",
      "is-forfeit": false, "match-order": 1, status: "completed", "created-at": timestamp, "updated-at": timestamp,
    }],
  };
  const published: TournamentBundle = { ...draft, matches: [], tournament: { ...draft.tournament, "tournament-name": "公開時の大会" } };
  const other: TournamentBundle = { ...published, tournament: { ...published.tournament, "tournament-id": "synthetic-other" } };
  const data: WorkspaceData = {
    tournaments: [other, published], players: [], notices: [],
    "rating-state": null, "cloudflare-preview-revision": 7,
  };
  return { id, draft, other, data };
}

describe("大会下書きの保存とサーバーからの復元", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    storage.record = undefined;
    storage.read.mockImplementation(async () => snapshot());
    storage.write.mockImplementation((_ref, value: ActiveWorkspaceDraft) => { storage.record = structuredClone(value); });
    storage.calculate.mockImplementation(async (data: WorkspaceData) => ({ ...data, ...recalculateWorkspaceRating(data) }));
  });

  it("スコア0と試合結果を保持し、対象外の大会や公開状態を書き換えない", async () => {
    const { id, draft, other, data } = fixture();
    const baseline = structuredClone(data);
    const input = { uid, bundle: { ...draft, "rating-changes-by-match": {} }, baseRevision: 7 };
    const saved = await saveTournamentDraft(input);
    await expect(saveTournamentDraft({ ...input, expectedToken: saved["draft-token"] })).resolves.toEqual(saved);
    expect(storage.write).toHaveBeenCalledTimes(1);
    expect(JSON.parse(saved.payload)).not.toHaveProperty("rating-changes-by-match");

    const canEdit = vi.fn();
    const result = await restoreSelectedTournamentDraft({
      uid, summary: { id, token: saved["draft-token"] }, data, assertCanEditTournament: canEdit, replaceTournamentBundle,
    });
    expect(storage.read).toHaveBeenCalledTimes(1);
    expect(canEdit).toHaveBeenCalledTimes(2);
    expect(storage.calculate).toHaveBeenCalledTimes(1);
    expect(result.tournaments.map(({ tournament }) => tournament["tournament-name"])).toEqual([
      other.tournament["tournament-name"], draft.tournament["tournament-name"],
    ]);
    expect(result.tournaments[1].matches).toEqual(draft.matches);
    expect(result["cloudflare-preview-revision"]).toBe(7);
    expect(data).toEqual(baseline);
    expect(storage.write).toHaveBeenCalledTimes(1);
  });

  it("別端末の新しい保存と一時的な読込エラーでは復元せず、再取得後に最新を復元する", async () => {
    const { id, draft, data } = fixture();
    const first = await saveTournamentDraft({ uid, bundle: draft, baseRevision: 7 });
    const changed = { ...draft, tournament: { ...draft.tournament, "tournament-name": "新しい下書き" } };
    const latest = await saveTournamentDraft({ uid, bundle: changed, baseRevision: 7, expectedToken: first["draft-token"] });
    expect(latest["draft-token"]).not.toBe(first["draft-token"]);
    const options = { uid, data, assertCanEditTournament: vi.fn(), replaceTournamentBundle };
    await expect(restoreSelectedTournamentDraft({ ...options, summary: { id, token: first["draft-token"] } }))
      .rejects.toThrow("別端末で一時保存が更新されました");
    storage.read.mockRejectedValueOnce(new Error("合成の通信エラー"));
    const summary = { id, token: latest["draft-token"] };
    await expect(restoreSelectedTournamentDraft({ ...options, summary })).rejects.toThrow("合成の通信エラー");
    expect(options.assertCanEditTournament).not.toHaveBeenCalled();
    expect(storage.calculate).not.toHaveBeenCalled();
    expect(data.tournaments[1].tournament["tournament-name"]).toBe("公開時の大会");

    const result = await restoreSelectedTournamentDraft({ ...options, summary });
    expect(result.tournaments[1].tournament["tournament-name"]).toBe("新しい下書き");
    expect(storage.write).toHaveBeenCalledTimes(2);
  });

  it("レート再計算に失敗しても大会と保存済み下書きを保ち、再試行で復元できる", async () => {
    const { id, draft, data } = fixture();
    const original = structuredClone(data);
    const saved = await saveTournamentDraft({ uid, bundle: draft, baseRevision: 7 });
    const savedRecord = structuredClone(storage.record);
    const summary = { id, token: saved["draft-token"] };
    const input = { uid, summary, data, assertCanEditTournament: vi.fn(), replaceTournamentBundle };
    storage.calculate.mockRejectedValueOnce(new Error("合成のレート計算エラー"));

    await expect(restoreSelectedTournamentDraft(input)).rejects.toThrow("合成のレート計算エラー");
    expect(data).toEqual(original);
    expect(storage.record).toEqual(savedRecord);
    expect(storage.write).toHaveBeenCalledTimes(1);

    const recovered = await restoreSelectedTournamentDraft(input);
    expect(recovered.tournaments[1].tournament["tournament-name"]).toBe(draft.tournament["tournament-name"]);
    expect(recovered.tournaments[1].matches).toEqual(draft.matches);
    expect(recovered.tournaments[0]).toBe(data.tournaments[0]);
    expect(recovered["cloudflare-preview-revision"]).toBe(7);
    expect(storage.read).toHaveBeenCalledTimes(2);
    expect(storage.calculate).toHaveBeenCalledTimes(2);
    expect(storage.record).toEqual(savedRecord);
    expect(storage.write).toHaveBeenCalledTimes(1);
    expect(data).toEqual(original);
  });
});
