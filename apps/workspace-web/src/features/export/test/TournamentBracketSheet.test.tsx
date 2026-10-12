import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TournamentBracketSheet } from "../TournamentBracketSheet";
import { buildTournamentBracketTemplateForSpec } from "../tournamentBracket";

describe("TournamentBracketSheet", () => {
  it("16枠シード式は左右対称レイアウトと順位欄を表示する", () => {
    const template = buildTournamentBracketTemplateForSpec("seeded", 16);
    const { container } = render(<TournamentBracketSheet template={template} />);

    expect(container.querySelector('[data-layout="seeded-sixteen"]')).toBeInTheDocument();
    expect(screen.getByText("1位")).toBeInTheDocument();
    expect(screen.getByText("4位")).toBeInTheDocument();
  });

  it("各記入行に勝敗欄と得点欄を表示する", () => {
    const template = buildTournamentBracketTemplateForSpec("one-league-standard", 8);
    render(<TournamentBracketSheet template={template} />);

    expect(screen.getAllByLabelText("勝敗記入欄").length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("得点記入欄").length).toBeGreaterThan(0);
  });
});
