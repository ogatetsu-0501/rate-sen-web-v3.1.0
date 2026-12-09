import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextFinalsMatch } from "@core/bracket";
import { FINAL_ROUNDS } from "@shared/constants";
import type { ScheduledMatch } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { ensureNextFinalMatch } from "../finalsProgression";

vi.mock("@core/bracket", async (importOriginal) => ({
  ...await importOriginal<typeof import("@core/bracket")>(),
  nextFinalsMatch: vi.fn(),
}));

const next = vi.mocked(nextFinalsMatch);
const scheduled: ScheduledMatch = {
  "player-1-management-id": "01",
  "player-2-management-id": "02",
  "round-name": FINAL_ROUNDS[0],
  "group-name": "",
  "match-order": 9,
};
const starting: TournamentBundle = {
  tournament: {
    "tournament-id": "t1", "tournament-name": "大会", "held-on": "2026-12-08",
    "participant-ids": ["01", "02"], "preliminary-league-count": 1, "preliminary-match-count": 1,
    "finals-advance-mode": "standard", "preliminary-groups": {}, "group-janken-orders": {},
    "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": "", "placement-player-ids": [],
    "bey-entries": {}, "finalized-at": "", "created-at": "", "updated-at": "", revision: 1,
  },
  matches: [],
};

describe("決勝の次試合", () => {
  beforeEach(() => { next.mockReset(); });

  it("次の試合がなければ大会データを変更しない", () => {
    expect(ensureNextFinalMatch(starting)).toBe(starting);
  });

  it("次の試合を未入力で追加し、元データを変更しない", () => {
    next.mockReturnValue(scheduled);
    const updated = ensureNextFinalMatch(starting);
    expect(starting.matches).toEqual([]);
    expect(updated.matches).toHaveLength(1);
    expect(updated.matches[0]).toMatchObject({
      "player-1-management-id": "01", "player-2-management-id": "02",
      "match-order": 1, "player-1-score": null, "player-2-score": null, status: "pending",
    });
  });

  it("同じラウンドで左右が逆でも試合を重複追加しない", () => {
    next.mockReturnValue(scheduled);
    const updated = ensureNextFinalMatch(starting);
    next.mockReturnValue({
      ...scheduled, "player-1-management-id": "02", "player-2-management-id": "01",
    });
    expect(ensureNextFinalMatch(updated)).toBe(updated);
  });
});
