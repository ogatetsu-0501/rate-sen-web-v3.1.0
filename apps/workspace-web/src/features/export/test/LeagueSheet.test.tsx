import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ScheduledMatch } from "@shared/types";
import { LeagueSheet } from "../LeagueSheet";

function matchForGroup(groupName: "A" | "B"): ScheduledMatch {
  return {
    "player-1-management-id": "player-a",
    "player-2-management-id": "player-b",
    "round-name": "予選総当たり",
    "group-name": groupName,
    "match-order": 1,
  };
}

describe("LeagueSheet", () => {
  it("大会情報に依存せずA/B表記とセルごとの記入方向ガイドを表示する", () => {
    const { container } = render(
      <LeagueSheet
        playerIds={["player-a", "player-b"]}
        matches={[matchForGroup("A")]}
      />,
    );

    expect(screen.getByText("BeyRate")).toBeInTheDocument();
    expect(container.querySelector('[data-score-guide="( A - B )"]')).toBeInTheDocument();
    expect(container.querySelector('[data-score-guide="( B - A )"]')).toBeInTheDocument();
  });

  it("表示する枠を入れ替えると対戦順の参加者記号も変わる", () => {
    const matches = [matchForGroup("A")];
    const { container, rerender } = render(<LeagueSheet playerIds={["player-a", "player-b"]} matches={matches} />);
    const labels = () => [...container.querySelectorAll(".league-sheet__schedule-player")]
      .map(node => node.textContent?.trim());
    expect(labels()).toEqual(["A", "B"]);
    rerender(<LeagueSheet playerIds={["player-b", "player-a"]} matches={matches} />);
    expect(labels()).toEqual(["B", "A"]);
  });

  it("既存の大会画面では指定グループの対戦順だけを表示する", () => {
    const { container } = render(
      <LeagueSheet
        groupName="B"
        playerIds={["player-a", "player-b"]}
        matches={[matchForGroup("A"), matchForGroup("B")]}
      />,
    );

    // このテストで描画した帳票だけを対象にし、他テストのDOMに影響されないようにします。
    expect(within(container).getByText("1試合")).toBeInTheDocument();
  });
});

it("読み上げでも同じ試合の記入方向と斜線の対戦なしを区別できる", () => {
  render(<LeagueSheet playerIds={["player-a", "player-b", "player-c"]} matches={[matchForGroup("A")]} />);
  const table = within(screen.getByRole("table"));
  expect(table.getByRole("cell", { name: "第1試合、得点記入順 A 対 B" })).toBeInTheDocument();
  expect(table.getByRole("cell", { name: "第1試合、得点記入順 B 対 A" })).toBeInTheDocument();
  expect(table.getAllByRole("cell", { name: "対戦なし" })).toHaveLength(7);
});
