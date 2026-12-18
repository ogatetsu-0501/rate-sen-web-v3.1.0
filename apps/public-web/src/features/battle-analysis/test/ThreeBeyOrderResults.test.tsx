import { fireEvent, render, screen } from "@testing-library/react";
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
  const table = screen.getByRole("columnheader", { name: "相手の出し順" }).closest("table");
  if (!table) throw new Error("対戦順の表がありません。");
  const rowsOnPage = () => Array.from(table.tBodies[0].rows);
  const ranksOnPage = () => rowsOnPage().map((row) => row.cells[0].textContent);
  const firstPageRanks = Array.from({ length: 100 }, (_, index) => String(index + 1));
  const previous = screen.getByRole("button", { name: "前へ" });
  const next = screen.getByRole("button", { name: "次へ" });
  expect(screen.getByText("1 / 2ページ")).toBeInTheDocument();
  expect(ranksOnPage()).toEqual(firstPageRanks);
  expect(previous).toBeDisabled();
  fireEvent.click(next);
  expect(screen.getByText("2 / 2ページ")).toBeInTheDocument();
  expect(ranksOnPage()).toEqual(["101"]);
  expect(rowsOnPage()[0].cells[3]).toHaveTextContent("0.0%");
  expect(next).toBeDisabled();
  fireEvent.click(previous);
  expect(screen.getByText("1 / 2ページ")).toBeInTheDocument();
  expect(ranksOnPage()).toEqual(firstPageRanks);
});
