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
  ])("シード式$participants人は従来どおり$layoutの用紙を使う", ({ participants, rounds, layout }) => {
    const template = buildTournamentBracketTemplateForSpec("seeded", participants);
    const { container } = render(<TournamentBracketSheet template={template} />);
    expect(container.querySelector(`[data-layout="${layout}"]`)).toHaveAttribute("data-round-count", rounds);
    expect(screen.getByText("名前・勝敗・得点を記入")).toBeInTheDocument();
    expect(screen.getByText("決勝")).toBeInTheDocument();
  });

  it.each([17, 30, 32])("32枠シード式 (%i人) は左右の結線と記入欄を表示する", (participants) => {
    const template = buildTournamentBracketTemplateForSpec("seeded", participants);
    const { container } = render(<TournamentBracketSheet template={template} />);
    const tree = screen.getByLabelText("32人トーナメント表");
    expect(container.querySelector('[data-layout="thirty-two-player"]')).toHaveAttribute("data-round-count", "5");
    expect(tree.querySelectorAll('[data-slot-position]')).toHaveLength(32);
    expect(tree.querySelectorAll('[data-slot-label="BYE"]')).toHaveLength(32 - participants);
    expect(tree.querySelectorAll('[data-match-label]')).toHaveLength(31);
    expect(tree.querySelectorAll('[data-score-label]')).toHaveLength(64);
    const brand = screen.getByText("BEYRate", { exact: true });
    expect(brand).toHaveAttribute("x", "707");
    expect(brand).toHaveAttribute("y", "39");
    for (const heading of ["32人トーナメント表", "名前・得点を記入／勝者は結線をたどる", "ベスト32", "ベスト16", "準々決勝", "準決勝", "決勝"]) {
      expect(screen.queryByText(heading, { exact: true })).not.toBeInTheDocument();
    }
    // 名前欄に連結する1回戦32欄と、それ以外の結線外の上下配置を確認する。
    expect(tree.querySelectorAll('[data-score-side="inline"]')).toHaveLength(32);
    for (const score of tree.querySelectorAll('[data-score-label]')) {
      const rect = score.querySelector("rect");
      const top = Number(rect?.getAttribute("y"));
      const height = Number(rect?.getAttribute("height"));
      const line = Number(score.getAttribute("data-line-y"));
      const side = score.getAttribute("data-score-side");
      if (side === "inline") {
        const x = Number(rect?.getAttribute("x"));
        const width = Number(rect?.getAttribute("width"));
        const right = x > 707;
        expect(height).toBeGreaterThanOrEqual(40);
        expect(width).toBeGreaterThanOrEqual(40);
        expect(top + height / 2).toBe(line);
        const entry = [...tree.querySelectorAll('[data-slot-position] rect')].find(name =>
          Number(name.getAttribute("y")) === top && (Number(name.getAttribute("x")) > 707) === right);
        expect(entry).toBeInTheDocument();
        expect(Number(entry?.getAttribute("height"))).toBe(height);
        expect(Number(entry?.getAttribute("width"))).toBe(210);
        const entryX = Number(entry?.getAttribute("x"));
        expect(right ? x + width : x).toBe(right ? entryX : entryX + 210);
        // 番号欄は左右とも紙の外側。名前記入欄をスコア欄のすぐ隣にする。
        const entryGroup = entry?.parentElement;
        expect(Number(entryGroup?.querySelector("line")?.getAttribute("x1"))).toBe(right ? entryX + 210 - 44 : entryX + 44);
        expect(Number(entryGroup?.querySelector("text")?.getAttribute("x"))).toBe(right ? entryX + 210 - 22 : entryX + 22);
        const edge = right ? x : x + width;
        const label = score.getAttribute("data-score-label") ?? "";
        const match = tree.querySelector(`[data-match-label="${label.replace(/ [12]$/, "")}"]`);
        const path = match?.getAttribute("d") ?? "";
        if (label.endsWith(" 1")) expect(path.startsWith(`M ${edge} ${line} H `)).toBe(true);
        else expect(path.endsWith(`V ${line} H ${edge}`)).toBe(true);
      } else if (side === "above") expect(top + height).toBeLessThan(line);
      else expect(top).toBeGreaterThan(line);
    }
    const scores = [...tree.querySelectorAll('[data-score-label] rect')];
    for (const [index, rect] of scores.entries()) {
      const box = (node: Element) => ({ x: Number(node.getAttribute("x")), y: Number(node.getAttribute("y")), w: Number(node.getAttribute("width")), h: Number(node.getAttribute("height")) });
      const a = box(rect);
      for (const next of scores.slice(index + 1)) {
        const b = box(next);
        expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
      }
    }
    expect(screen.getByLabelText("優勝")).toBeInTheDocument();
    expect(screen.queryByLabelText("優勝者記入欄")).not.toBeInTheDocument();
    expect(screen.getByLabelText("4位記入欄")).toBeInTheDocument();
  });

  it("32人用紙は上下の各枠を番号で識別でき、3位決定戦も記入できる", () => {
    const template = buildTournamentBracketTemplateForSpec("thirty-two-player-manual", 2);
    const { rerender } = render(<TournamentBracketSheet template={template} />);
    const tree = screen.getByLabelText("32人トーナメント表");
    expect([...tree.querySelectorAll('[data-slot-position]')].map(slot => slot.getAttribute("data-slot-label")))
      .toEqual(Array.from({ length: 32 }, (_, index) => String(index + 1)));
    const third = screen.getByLabelText("3位決定戦");
    const left = third.querySelector('[data-third-place-name="1"]');
    const right = third.querySelector('[data-third-place-name="2"]');
    expect(left).toBeInTheDocument();
    expect(right).toBeInTheDocument();
    const leftEdge = Number(left?.getAttribute("x")) + Number(left?.getAttribute("width"));
    const rightEdge = Number(right?.getAttribute("x"));
    const centerY = Number(left?.getAttribute("y")) + Number(left?.getAttribute("height")) / 2;
    expect(Number(right?.getAttribute("y")) + Number(right?.getAttribute("height")) / 2).toBe(centerY);
    expect(third.querySelector('[data-third-place-connector]')).toHaveAttribute("d", `M ${leftEdge} ${centerY} H ${rightEdge} M ${(leftEdge + rightEdge) / 2} ${centerY} V 918`);
    expect(third.querySelectorAll('[data-score-side="above"]')).toHaveLength(2);
    rerender(<TournamentBracketSheet template={{ ...template, "third-place-slots": null }} />);
    expect(screen.queryByLabelText("3位決定戦")).not.toBeInTheDocument();
    expect(tree.querySelector('[data-third-place-connector]')).not.toBeInTheDocument();
    expect(tree.querySelectorAll('[data-third-place-name]')).toHaveLength(0);
    expect(tree.querySelectorAll('[data-score-label]')).toHaveLength(62);
    expect(screen.queryByLabelText("4位記入欄")).not.toBeInTheDocument();
    expect(screen.getByLabelText("優勝")).toBeInTheDocument();
    expect(screen.queryByLabelText("優勝者記入欄")).not.toBeInTheDocument();
  });

  it("32人用紙は8人用紙と同じ王冠模様を使う", () => {
    const { rerender } = render(<TournamentBracketSheet template={buildTournamentBracketTemplateForSpec("two-league-standard", 8)} />);
    const oldPath = screen.getByLabelText("優勝").querySelector("path")?.getAttribute("d");
    expect(oldPath).toBeTruthy();
    rerender(<TournamentBracketSheet template={buildTournamentBracketTemplateForSpec("thirty-two-player-manual", 32)} />);
    expect(screen.getByLabelText("優勝").querySelector("path")).toHaveAttribute("d", oldPath);
    expect(screen.queryByLabelText("優勝者記入欄")).not.toBeInTheDocument();
    expect(screen.getByLabelText("1位記入欄")).toBeInTheDocument();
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
