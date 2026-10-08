import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PRELIMINARY_ROUND } from "@shared/constants";
import type { MatchRecord, PlayerRecord, TournamentRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { MatchEntryView } from "../MatchEntryView";

const players: PlayerRecord[] = [
  {
    "management-id": "player-a",
    "player-name": "アルファ",
    "is-anonymous": false,
    "login-id": "",
    "firebase-uid": "",
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": false,
    "created-at": "",
    "updated-at": "",
  },
  {
    "management-id": "player-b",
    "player-name": "ベータ",
    "is-anonymous": false,
    "login-id": "",
    "firebase-uid": "",
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": false,
    "created-at": "",
    "updated-at": "",
  },
];

function tournamentRecord(): TournamentRecord {
  return {
    "tournament-id": "tournament-1",
    "tournament-name": "テスト大会",
    "held-on": "2026-10-08",
    "participant-ids": ["player-a", "player-b"],
    "preliminary-league-count": 1,
    "preliminary-match-count": 1,
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: ["player-a", "player-b"] },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": "",
    "updated-at": "",
    revision: 1,
  };
}

function pendingMatch(): MatchRecord {
  return {
    "match-id": "match-1",
    "player-1-management-id": "player-a",
    "player-2-management-id": "player-b",
    "player-1-score": null,
    "player-2-score": null,
    "round-name": PRELIMINARY_ROUND,
    "group-name": "A",
    "is-forfeit": false,
    "match-order": 1,
    status: "pending",
    "created-at": "",
    "updated-at": "",
  };
}

describe("MatchEntryView", () => {
  it("ベイ登録が0件でも試合結果を入力できる", async () => {
    const bundle: TournamentBundle = {
      tournament: tournamentRecord(),
      matches: [pendingMatch()],
    };

    render(
      <MatchEntryView
        players={players}
        tournaments={[bundle]}
        selectedTournamentId="tournament-1"
        isBusy={false}
        onSelectTournament={vi.fn()}
        onSaveMatch={vi.fn(async () => {})}
        onFinalizePreliminary={vi.fn(async () => {})}
        onFinalizeTournament={vi.fn(async () => {})}
      />,
    );

    expect(await screen.findByRole("heading", { name: "結果入力" })).toBeInTheDocument();
    expect(await screen.findByLabelText("対戦者1のスコア")).toBeInTheDocument();
    expect(screen.queryByText("結果入力の前に、参加者全員の3ベイを登録してください。")).not.toBeInTheDocument();
  });
});
