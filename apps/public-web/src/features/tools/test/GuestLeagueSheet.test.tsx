import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ScheduledMatch } from "@shared/types";
import { GuestLeagueSheet } from "../GuestLeagueSheet";

const MATCHES: ScheduledMatch[] = [
  {
    "player-1-management-id": "guest-a",
    "player-2-management-id": "guest-b",
    "round-name": "予選総当たり",
    "group-name": "A",
    "match-order": 1,
  },
];

describe("GuestLeagueSheet", () => {
  it("A側とB側で行側参加者を左にした記入方向ガイドを表示する", () => {
    const { container } = render(
      <GuestLeagueSheet
        title="テスト大会"
        heldOn="2026-09-01"
        participantIds={["guest-a", "guest-b"]}
        matches={MATCHES}
      />,
    );

    expect(screen.getByRole("heading", { name: "BEYRate", level: 3 })).toBeInTheDocument();
    expect(container.querySelector('[data-score-guide="( A - B )"]')).toBeInTheDocument();
    expect(container.querySelector('[data-score-guide="( B - A )"]')).toBeInTheDocument();
  });
});

it("公開総当たり表の読み上げ名で得点の記入方向と対戦なしを区別できる", () => {
  render(
    <GuestLeagueSheet
      title="テスト大会"
      heldOn="2026-09-01"
      participantIds={["guest-a", "guest-b", "guest-c"]}
      matches={MATCHES}
    />,
  );
  const table = within(screen.getByRole("table"));
  expect(table.getByRole("cell", { name: "第1試合、得点記入順 A 対 B" })).toBeInTheDocument();
  expect(table.getByRole("cell", { name: "第1試合、得点記入順 B 対 A" })).toBeInTheDocument();
  expect(table.getAllByRole("cell", { name: "対戦なし" })).toHaveLength(7);
});
