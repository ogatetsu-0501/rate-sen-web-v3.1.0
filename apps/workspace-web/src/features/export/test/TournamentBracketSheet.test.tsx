import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TournamentBracketSheet } from "../TournamentBracketSheet";
import { buildTournamentBracketTemplateForSpec } from "../tournamentBracket";

describe("TournamentBracketSheet", () => {
  it("16枠シード式は左右対称レイアウトと順位欄を表示する", () => {
    const template = buildTournamentBracketTemplateForSpec("seeded", 16);
    const { container } = render(<TournamentBracketSheet template={template} />);

    expect(container.querySelector('[data-layout="bilateral"]')).toBeInTheDocument();
    expect(screen.getAllByText("準々決勝")).toHaveLength(2);
    expect(screen.getAllByText("準決勝")).toHaveLength(2);
    expect(screen.getByText("決勝")).toBeInTheDocument();
    expect(screen.getByText("1位")).toBeInTheDocument();
    expect(screen.getByText("4位")).toBeInTheDocument();
  });

  it("3リーグ通常方式も左右の山から中央決勝へ進む", () => {
    const template = buildTournamentBracketTemplateForSpec("three-league-standard", 16);
    const { container } = render(<TournamentBracketSheet template={template} />);

    expect(container.querySelector('[data-layout="bilateral"]')).toBeInTheDocument();
    expect(screen.getAllByText("予備戦")).toHaveLength(2);
    expect(screen.getAllByText("準々決勝")).toHaveLength(2);
    expect(screen.getAllByText("準決勝")).toHaveLength(2);
    expect(screen.getByText("3位決定戦")).toBeInTheDocument();
  });

  it("各記入行に勝敗欄と得点欄を表示する", () => {
    const template = buildTournamentBracketTemplateForSpec("one-league-standard", 8);
    render(<TournamentBracketSheet template={template} />);

    expect(screen.getAllByLabelText("勝敗記入欄").length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("得点記入欄").length).toBeGreaterThan(0);
  });
});
