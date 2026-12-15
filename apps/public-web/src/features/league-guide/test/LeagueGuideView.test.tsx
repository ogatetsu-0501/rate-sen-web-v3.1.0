import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LeagueGuideView } from "../LeagueGuideView";

describe("LeagueGuideView", () => {
  it("大会形式の表を共通の横スクロール領域の直下に置く", () => {
    render(<LeagueGuideView />);

    const scroller = screen.getByRole("region", { name: "参加人数別の大会形式" });
    const table = within(scroller).getByRole("table");
    expect(scroller).toHaveClass("table-scroll");
    expect(scroller.tabIndex).toBe(0);
    scroller.focus();
    expect(scroller).toHaveFocus();
    expect(table.parentElement).toBe(scroller);
    expect(within(table).getByRole("columnheader", { name: "使用トーナメント表" })).toBeInTheDocument();
  });

  it("人数表記・BYE・抽選ルール・実トーナメント表サンプルを表示する", () => {
    render(<LeagueGuideView />);

    expect(screen.getByText("リーグ分け早見表")).toBeInTheDocument();
    expect(screen.getByText("A8人")).toBeInTheDocument();
    expect(screen.getByText("1リーグ8人は各自7試合")).toBeInTheDocument();
    expect(screen.getByText(/複数リーグに8人の枠がある場合は従来どおり各自6試合/)).toBeInTheDocument();
    expect(screen.getByText("12〜15人はBYE（不戦勝）あり")).toBeInTheDocument();
    expect(screen.getByText("リーグ境界の2人はレート差に関係なく抽選")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "8人トーナメント表" }));
    expect(screen.getByLabelText("8人トーナメント表の配置サンプル")).toBeInTheDocument();
    expect(screen.getByText("B3")).toBeInTheDocument();
  });
  it("タブの矢印・Home・Endでフォーカスと表が一緒に切り替わる", () => {
    render(<LeagueGuideView />);
    const first = screen.getByRole("tab", { name: "4人トーナメント表" });
    const second = screen.getByRole("tab", { name: "8人トーナメント表" });
    const last = screen.getByRole("tab", { name: "12人トーナメント表" });

    function expectSelection(tab: HTMLElement) {
      const panel = screen.getByRole("tabpanel", { name: tab.textContent ?? "" });
      expect(tab).toHaveAttribute("aria-selected", "true");
      expect(tab).toHaveAttribute("tabindex", "0");
      expect(tab).toHaveAttribute("aria-controls", panel.id);
      expect(panel).toHaveAttribute("aria-labelledby", tab.id);
      expect(panel).toHaveAttribute("tabindex", "0");
      for (const other of [first, second, last].filter(item => item !== tab)) {
        expect(other).toHaveAttribute("tabindex", "-1");
        expect(other).toHaveAttribute("aria-selected", "false");
      }
    }

    first.focus();
    expectSelection(first);
    fireEvent.keyDown(first, { key: "ArrowLeft" });
    expect(last).toHaveFocus();
    expectSelection(last);
    fireEvent.keyDown(last, { key: "ArrowRight" });
    expect(first).toHaveFocus();
    expectSelection(first);
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(second).toHaveFocus();
    expectSelection(second);
    fireEvent.keyDown(second, { key: "End" });
    expect(last).toHaveFocus();
    expectSelection(last);
    fireEvent.keyDown(last, { key: "Home" });
    expect(first).toHaveFocus();
    expectSelection(first);
    expect(fireEvent.keyDown(first, { key: "ArrowDown" })).toBe(true);
    expect(first).toHaveFocus();
  });
});
