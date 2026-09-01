import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ScheduledMatch } from "@shared/types";
import { LeagueSheet } from "../LeagueSheet";

const MATCHES: ScheduledMatch[] = [
  {
    "player-1-management-id": "player-a",
    "player-2-management-id": "player-b",
    "round-name": "予選総当たり",
    "group-name": "B",
    "match-order": 1,
  },
];

describe("LeagueSheet", () => {
  it("管理者版もA/B表記とセルごとの記入方向ガイドを表示する", () => {
    const { container } = render(
      <LeagueSheet
        tournamentName="テスト大会"
        heldOn="2026-09-01"
        groupName="B"
        leagueCount={3}
        playerIds={["player-a", "player-b"]}
        matches={MATCHES}
      />,
    );

    expect(screen.getByText("レギュラーリーグ")).toBeInTheDocument();
    expect(container.querySelector('[data-score-guide="( A - B )"]')).toBeInTheDocument();
    expect(container.querySelector('[data-score-guide="( B - A )"]')).toBeInTheDocument();
  });
});
