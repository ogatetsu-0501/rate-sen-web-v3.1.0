import { describe, expect, it } from "vitest";
import type { PlayerRecord, TournamentRecord, MatchRecord } from "@shared/types";
import { PRELIMINARY_ROUND } from "@shared/constants";
import { calculateTournamentRatingPeriod, createInitialRatingState } from "@core/index";
import { recalculateWorkspaceData } from "../ratingWorkspace";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";

// 実際の選手情報を使用しない合成大会です。
const players: PlayerRecord[] = ["0001", "0002", "0003"].map(id => ({
  "management-id": id, "player-name": id, "is-anonymous": false,
  "login-id": "", "firebase-uid": "", "is-active": true,
  "is-rating-participant": true, "is-login-enabled": false,
  "created-at": "2026-01-01T00:00:00Z", "updated-at": "2026-01-01T00:00:00Z",
}));

function bundle(id: string, date: string, reverse = false): TournamentBundle {
  const timestamp = date + "T00:00:00Z";
  const tournament: TournamentRecord = {
    "tournament-id": id, "tournament-name": id, "held-on": date,
    "participant-ids": ["0001", "0002"], "preliminary-league-count": 1,
    "preliminary-match-count": 1, "finals-advance-mode": "standard",
    "preliminary-groups": { A: ["0001", "0002"] }, "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": timestamp, "placement-player-ids": [],
    "bey-entries": {}, "finalized-at": timestamp, "created-at": timestamp,
    "updated-at": timestamp, revision: 1,
  };
  const match: MatchRecord = {
    "match-id": id + "-match", "player-1-management-id": "0001", "player-2-management-id": "0002",
    "player-1-score": reverse ? 2 : 4, "player-2-score": reverse ? 4 : 2,
    "round-name": PRELIMINARY_ROUND, "group-name": "A", "is-forfeit": false,
    "match-order": 1, status: "completed", "created-at": timestamp, "updated-at": timestamp,
  };
  return { tournament, matches: [match] };
}

function workspace(tournaments: TournamentBundle[]): WorkspaceData {
  return { players, tournaments, notices: [], "rating-state": null };
}

describe("管理画面の共通レート計算", () => {
  it("2026年度の既存大会順計算と一致する", () => {
    const first = bundle("first", "2026-09-12");
    const second = bundle("second", "2026-11-10", true);
    const legacyFirst = calculateTournamentRatingPeriod(players, first.tournament, first.matches, {});
    const legacySecond = calculateTournamentRatingPeriod(players, second.tournament, second.matches, legacyFirst["next-states"]);
    const result = recalculateWorkspaceData(workspace([second, first]));
    expect(result["rating-state"]?.players).toEqual(legacySecond["next-states"]);
    expect(result["rating-state"]?.["last-tournament-id"]).toBe("second");
    expect(result.tournaments[0].tournament["public-ratings"]).toEqual(legacySecond["public-ratings"]);
  });

  it("2027年4月に初期状態へ戻す", () => {
    const first = bundle("legacy", "2027-03-31");
    const next = bundle("new-season", "2027-04-01", true);
    const result = recalculateWorkspaceData(workspace([first, next]));
    const fresh = recalculateWorkspaceData(workspace([next]));
    expect(result["rating-state"]?.players).toEqual(fresh["rating-state"]?.players);
    expect(result["rating-state"]?.players["0003"]).toEqual(createInitialRatingState());
  });

  it("試合別変動を大会レートと同じ計算から生成する", () => {
    const first = bundle("first", "2026-09-12");
    const result = recalculateWorkspaceData(workspace([first]));
    const changes = result.tournaments[0]["rating-changes-by-match"]?.["first-match"];
    const ratings = result.tournaments[0].tournament["public-ratings"];
    expect(changes?.["0001"]).toBeGreaterThan(0);
    expect(changes?.["0002"]).toBeLessThan(0);
    expect(changes?.["0001"]).toBe(ratings?.find(rating => rating["player-id"] === "0001")?.["rating-change"]);
    expect(changes?.["0002"]).toBe(ratings?.find(rating => rating["player-id"] === "0002")?.["rating-change"]);
    expect(first["rating-changes-by-match"]).toBeUndefined();
  });
});
