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
    expect(screen.queryByText("準決勝1敗者")).not.toBeInTheDocument();
    expect(screen.queryByText("準決勝2敗者")).not.toBeInTheDocument();
  });

  it("1試合だけのシード式は通常レイアウトと用紙の見出しを表示する", () => {
    const template = buildTournamentBracketTemplateForSpec("seeded", 2);
    const { container } = render(<TournamentBracketSheet template={template} />);

    expect(container.querySelector('[data-layout="standard"]')).toHaveAttribute("data-round-count", "1");
    expect(screen.getByText("名前・勝敗・得点を記入")).toBeInTheDocument();
    expect(screen.getByText("決勝")).toBeInTheDocument();
  });

  it.each([
    { participants: 4, rounds: "2", layout: "bilateral" },
    { participants: 8, rounds: "3", layout: "bilateral" },
    { participants: 32, rounds: "5", layout: "standard" },
  ])("シード式$participants人は従来どおり$layoutの用紙を使う", ({ participants, rounds, layout }) => {
    const template = buildTournamentBracketTemplateForSpec("seeded", participants);
    const { container } = render(<TournamentBracketSheet template={template} />);
    expect(container.querySelector(`[data-layout="${layout}"]`)).toHaveAttribute("data-round-count", rounds);
    expect(screen.getByText("名前・勝敗・得点を記入")).toBeInTheDocument();
    expect(screen.getByText("決勝")).toBeInTheDocument();
  });

  it("3リーグ通常方式は配置エディタ確定版レイアウトを表示する", () => {
    const template = buildTournamentBracketTemplateForSpec("three-league-standard", 16);
    const { container } = render(<TournamentBracketSheet template={template} />);

    expect(container.querySelector('[data-layout="three-league-standard"]')).toBeInTheDocument();
    expect(screen.getByLabelText("3リーグ通常トーナメント表")).toBeInTheDocument();
    expect(screen.getByLabelText("優勝")).toBeInTheDocument();
    expect(screen.getAllByText("スコア")).toHaveLength(24);
    expect(container.querySelectorAll(".tournament-bracket-three-league__entry-name")).toHaveLength(12);
    expect(screen.queryByText("名前")).not.toBeInTheDocument();
    expect(screen.queryByText("準決勝1敗者")).not.toBeInTheDocument();
    expect(screen.queryByText("準決勝2敗者")).not.toBeInTheDocument();
    expect(screen.getByText("B3")).toBeInTheDocument();
    expect(screen.getByText("A5")).toBeInTheDocument();
    expect(screen.getByText("1位")).toBeInTheDocument();
    expect(screen.getByText("4位")).toBeInTheDocument();
  });

  it("1・2リーグ通常は8人用紙を使い、進出元文字を印字しない", () => {
    const template = buildTournamentBracketTemplateForSpec("two-league-standard", 8);
    const { container } = render(<TournamentBracketSheet template={template} />);

    expect(container.querySelector('[data-layout="eight-player-manual"]')).toBeInTheDocument();
    expect(screen.getByLabelText("8人トーナメント表")).toBeInTheDocument();
    expect(screen.getAllByText("スコア")).toHaveLength(16);
    expect(container.querySelectorAll(".tournament-bracket-three-league__entry-name")).toHaveLength(8);
    expect(screen.queryByText("名前")).not.toBeInTheDocument();
    expect(screen.queryByText("A1")).not.toBeInTheDocument();
    expect(container.querySelector('[data-slot-label="A1"]')).toBeInTheDocument();
    expect(container.querySelector('[data-slot-label="B3"]')).toBeInTheDocument();
    expect(screen.queryByText("準決勝1敗者")).not.toBeInTheDocument();
    expect(screen.queryByText("準決勝2敗者")).not.toBeInTheDocument();
  });
  it("3位決定戦なしの大会は印刷枠・得点欄・順位記入欄から除外する", () => {
    const template = buildTournamentBracketTemplateForSpec("two-league-standard", 8);
    template["third-place-slots"] = null;
    const { container } = render(<TournamentBracketSheet template={template} />);
    expect(screen.queryByText("3位決定戦")).not.toBeInTheDocument();
    expect(screen.queryByText("3位")).not.toBeInTheDocument();
    expect(screen.queryByText("4位")).not.toBeInTheDocument();
    expect(container.querySelector('[data-score-id="score-third-left"]')).not.toBeInTheDocument();
    expect(screen.getAllByText("スコア")).toHaveLength(14);
  });

});
