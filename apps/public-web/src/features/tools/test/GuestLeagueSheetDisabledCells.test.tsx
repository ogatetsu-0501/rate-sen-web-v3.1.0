import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GuestLeagueSheet } from "../GuestLeagueSheet";

describe("GuestLeagueSheet disabled cells", () => {
  it("公開ツールでも対戦なしセルは左上から右下の斜線を表示する", () => {
    const { container } = render(
      <GuestLeagueSheet title="" heldOn="" participantIds={["a", "b"]} matches={[]} />,
    );

    const diagonals = container.querySelectorAll('[data-disabled-diagonal="true"]');
    expect(diagonals).toHaveLength(4);
    expect(container.querySelectorAll(".guest-league-sheet__disabled-mark")).toHaveLength(0);
  });
});
