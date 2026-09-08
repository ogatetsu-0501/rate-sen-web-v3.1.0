import { describe, expect, it } from "vitest";
import type { TournamentRecord } from "@shared/types";
import { validateTournament } from "@core/index";

function baseTournament(): TournamentRecord {
  return {
    "tournament-id": "format-test",
    "tournament-name": "形式テスト",
    "held-on": "2026-09-08",
    "participant-ids": ["p1", "p2", "p3", "p4"],
    "preliminary-league-count": 1,
    "preliminary-match-count": 3,
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: ["p1", "p2", "p3", "p4"] },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": "2026-09-08T00:00:00Z",
    "updated-at": "2026-09-08T00:00:00Z",
    revision: 1,
  };
}

describe("tournament formats", () => {
  it("総当たりのみは1リーグなら受け付ける", () => {
    const tournament = baseTournament();
    tournament["tournament-format"] = "league-only";
    expect(() => validateTournament(tournament)).not.toThrow();
  });

  it("総当たりのみで複数リーグは拒否する", () => {
    const tournament = baseTournament();
    tournament["tournament-format"] = "league-only";
    tournament["preliminary-league-count"] = 2;
    expect(() => validateTournament(tournament)).toThrow("1リーグ");
  });

  it("トーナメントのみは参加者全員のシードがあれば受け付ける", () => {
    const tournament = baseTournament();
    tournament["tournament-format"] = "tournament-only";
    tournament["tournament-seed-player-ids"] = ["p1", "p2", "p3", "p4"];
    tournament["preliminary-match-count"] = 0;
    tournament["preliminary-groups"] = {};
    expect(() => validateTournament(tournament)).not.toThrow();
  });

  it("トーナメントのみでシード不足は拒否する", () => {
    const tournament = baseTournament();
    tournament["tournament-format"] = "tournament-only";
    tournament["tournament-seed-player-ids"] = ["p1", "p2", "p3"];
    tournament["preliminary-match-count"] = 0;
    tournament["preliminary-groups"] = {};
    expect(() => validateTournament(tournament)).toThrow("シード配置");
  });
});
