import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LeagueSheet } from "../LeagueSheet";

describe("LeagueSheet disabled cells", () => {
  it("対戦なしセルはハイフンではなく左上から右下の斜線を表示する", () => {
    const { container } = render(
      <LeagueSheet playerIds={["a", "b"]} matches={[]} />,
    );

    const diagonals = container.querySelectorAll('[data-disabled-diagonal="true"]');
    expect(diagonals).toHaveLength(4);
    expect(container.querySelectorAll(".league-sheet__disabled-mark")).toHaveLength(0);
    diagonals.forEach((svg) => {
      expect(svg.querySelector('line[x1="0"][y1="0"][x2="100"][y2="100"]')).toBeInTheDocument();
    });
  });
});
