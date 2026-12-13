import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RankingView } from "../RankingView";

describe("RankingView", () => {
  it("前回比が未取得でも順位を表示し、変動ゼロとは区別する", () => {
    render(<RankingView
      ranking={[
        { "player-id": "p-unknown", rating: 1600, "rating-change": null },
        { "player-id": "p-stable", rating: 1500, "rating-change": 0 },
      ]}
      playerNames={new Map([["p-unknown", "合成選手A"], ["p-stable", "合成選手B"]])}
    />);
    expect(screen.getByRole("status")).toHaveTextContent("最新大会の前回比を取得できませんでした");
    const unknown = screen.getByRole("row", { name: /合成選手A/ });
    const stable = screen.getByRole("row", { name: /合成選手B/ });
    expect(within(unknown).getByText("1600")).toBeInTheDocument();
    expect(within(unknown).getByText("未取得")).toBeInTheDocument();
    expect(within(stable).getByText("—")).toBeInTheDocument();
  });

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
  const calculateRanks = vi.spyOn(ranking, "entries");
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
  const table = screen.getByRole<HTMLTableElement>("table");
  const { rows } = table.tBodies[0];
  expect(rows).toHaveLength(100);
  expect(rows[0].cells[0]).toHaveTextContent(/^1$/);
  expect(rows[0].cells[1]).toHaveTextContent("更新後の公開名");
  expect(rows[0].cells[2]).toHaveTextContent(/^2026$/);
});
