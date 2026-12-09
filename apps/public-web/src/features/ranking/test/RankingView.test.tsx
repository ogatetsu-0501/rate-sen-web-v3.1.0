import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RankingView } from "../RankingView";

describe("RankingView", () => {
  it("完全に同じレートは同順位にして次の順位を人数分繰り下げる", () => {
    render(
      <RankingView
        ranking={[
          { "player-id": "p-1", rating: 1600, "rating-change": 10 },
          { "player-id": "p-2", rating: 1600, "rating-change": 5 },
          { "player-id": "p-3", rating: 1500, "rating-change": 0 },
          { "player-id": "p-4", rating: 1400, "rating-change": -5 },
        ]}
        playerNames={new Map([
          ["p-1", "選手1"],
          ["p-2", "選手2"],
          ["p-3", "選手3"],
          ["p-4", "選手4"],
        ])}
      />,
    );

    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[0]?.textContent)).toEqual([
      "1",
      "1",
      "3",
      "4",
    ]);
  });
});


it("メニュー開閉で順位を作り直さず、レートや公開名を更新すると表へ反映する", () => {
  const ranking = Array.from({ length: 100 }, (_, index) => ({
    "player-id": `fixture-${index}`, rating: 2000 - index, "rating-change": 0,
  }));
  const playerNames = new Map([["fixture-0", "合成選手"]]);
  const calculateRanks = vi.spyOn(ranking, "map");
  function Screen({ currentRanking = ranking, currentNames = playerNames }) {
    const [isOpen, setIsOpen] = useState(false);
    return (
      <>
        <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen((open) => !open)}>メニュー</button>
        <RankingView ranking={currentRanking} playerNames={currentNames} />
      </>
    );
  }
  const { rerender } = render(<Screen />);
  expect(calculateRanks).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
  expect(screen.getByRole("button", { name: "メニュー" }).getAttribute("aria-expanded")).toBe("true");
  expect(calculateRanks).toHaveBeenCalledTimes(1);

  const namesAfterUpdate = new Map([["fixture-0", "更新後の公開名"]]);
  const rankingAfterUpdate = [{ ...ranking[0], rating: 2026 }, ...ranking.slice(1)];
  rerender(<Screen currentRanking={rankingAfterUpdate} currentNames={namesAfterUpdate} />);
  const firstRow = screen.getByRole("row", { name: /更新後の公開名/ });
  expect(within(firstRow).getByText("2026")).toBeInTheDocument();
});
