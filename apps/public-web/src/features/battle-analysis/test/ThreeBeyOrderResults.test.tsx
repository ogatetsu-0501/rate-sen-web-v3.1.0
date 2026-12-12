import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { ThreeBeyOrderResults } from "../ThreeBeyOrderResults";
import { packThreeBeyRows } from "../threeBeyRowTransfer";

it("圧縮形式の対戦順を表示ページだけ復元し、101件目まで同じ順位と勝率で表示する", () => {
  const rows = Array.from({ length: 101 }, (_, index) => ({
    "own-order": [81, 27, 9, 3, 1].map((place) => Math.floor(index / place) % 3).concat(1, 2),
    "opponent-order": [2, 1, 0, 2, 1, 0, 2],
    "own-win-rate": 100 - index,
  }));
  const order = rows[0]["own-order"];
  render(
    <ThreeBeyOrderResults
      analysis={{
        matchups: [],
        "missing-pair-count": 0,
        "own-rankings": [{
          "own-order": order,
          "average-win-rate": 50,
          "worst-win-rate": 0,
          "best-win-rate": 100,
          "worst-opponent-order": order,
          "best-opponent-order": order,
        }],
        "all-rows": packThreeBeyRows(rows),
      }}
      nashBasis={null}
      strategyComparison={null}
      decks={{ own: [], opponent: [] }}
      beyText={() => ""}
      ownOrderCount={108}
      combinationCount={101}
      opponentTopCount={1}
      opponentTopCountInput="1"
      setOpponentTopCountInput={() => {}}
    />,
  );
  const toggle = screen.getByRole("button", { name: "全101通りの対戦順を表示" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  expect(screen.getByText("1 / 2ページ")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "次へ" }));
  expect(screen.getByText("2 / 2ページ")).toBeInTheDocument();
  const lastRow = screen.getByRole("row", { name: /^101\s/ });
  expect(within(lastRow).getByText("0.0%")).toBeInTheDocument();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "次へ" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "前へ" }));
  expect(screen.queryByRole("row", { name: /^101\s/ })).not.toBeInTheDocument();
});
