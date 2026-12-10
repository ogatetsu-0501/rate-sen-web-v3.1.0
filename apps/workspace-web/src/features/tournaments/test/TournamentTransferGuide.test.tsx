import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PlayerRecord, TournamentRecord } from "@shared/types";
import { TournamentTransferGuide } from "../TournamentTransferGuide";

function player(id: string, name: string): PlayerRecord {
  return {
    "management-id": id,
    "player-name": name,
    "is-anonymous": false,
    "login-id": "",
    "firebase-uid": "",
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": false,
    "created-at": "",
    "updated-at": "",
  };
}

function tournament(): TournamentRecord {
  return {
    "tournament-id": "t",
    "tournament-name": "test",
    "held-on": "2026-10-13",
    "participant-ids": ["a1", "a2", "a3", "a4", "a5", "b1", "b2", "b3", "b4"],
    "tournament-format": "league-and-tournament",
    "tournament-seed-player-ids": [],
    "preliminary-league-count": 2,
    "preliminary-match-count": 4,
    "preliminary-match-counts-by-league-size": { "size-5": 4, "size-4": 3 },
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: ["a1", "a2", "a3", "a4", "a5"], B: ["b1", "b2", "b3", "b4"] },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {
      A: ["a1", "a2", "a3", "a4", "a5"],
      B: ["b1", "b2", "b3", "b4"],
    },
    "preliminary-finalized-at": "2026-10-13T01:00:00Z",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": "",
    "updated-at": "",
    revision: 1,
  };
}

describe("TournamentTransferGuide", () => {
  it("2リーグ通常の8人用紙へ転記する位置と進出元を表示する", () => {
    const players = [
      player("a1", "A1選手"), player("a2", "A2選手"), player("a3", "A3選手"),
      player("a4", "A4選手"), player("a5", "A5選手"), player("b1", "B1選手"),
      player("b2", "B2選手"), player("b3", "B3選手"), player("b4", "B4選手"),
    ];
    render(<TournamentTransferGuide tournament={tournament()} players={players} />);

    expect(screen.getByText("決勝トーナメントへの転記")).toBeInTheDocument();
    expect(screen.getByText(/左上外/)).toBeInTheDocument();
    expect(screen.getByText(/B3 → b3｜B3選手/)).toBeInTheDocument();
    expect(screen.getByText(/A5 → a5｜A5選手/)).toBeInTheDocument();
  });

  it("固定BYE・未確定・確定済みの欠員を区別する", () => {
    const pending: TournamentRecord = {
      ...tournament(),
      "preliminary-league-count": 1,
      "preliminary-finalized-at": "",
      "confirmed-preliminary-rankings": {},
    };
    const { rerender } = render(<TournamentTransferGuide tournament={pending} players={[]} />);
    expect(screen.getAllByText(/BYE → BYE/)).toHaveLength(4);
    expect(screen.getByText(/A1 → 予選順位確定後/)).toBeInTheDocument();

    rerender(<TournamentTransferGuide tournament={{
      ...pending,
      "preliminary-finalized-at": "2026-10-13T01:00:00Z",
      "confirmed-preliminary-rankings": { A: ["a1"] },
    }} players={[player("a1", "合成選手A1")]} />);
    expect(screen.getByText(/A1 → a1｜合成選手A1/)).toBeInTheDocument();
    expect(screen.getByText(/A4 → BYE/)).toBeInTheDocument();
    expect(screen.getAllByText(/BYE → BYE/)).toHaveLength(4);
  });
});
