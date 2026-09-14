import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
