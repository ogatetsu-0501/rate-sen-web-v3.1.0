import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import type { StatisticsCustomEntry } from "@shared/types";
import { StatisticsScatterPlot } from "../components/StatisticsScatterPlot";

function point(key: string, name: string, adoptionDelta: number, winDelta: number | null): StatisticsCustomEntry {
  return {
    key, name, parts: [], "adoption-count": 2, "adoption-denominator": 4,
    "adoption-rate": 50, wins: 2, losses: 1, "match-count": 3, "win-rate": 66.7,
    "adoption-delta": adoptionDelta, "win-rate-delta": winDelta,
  };
}

const alpha = point("alpha", "合成A", 10, -20);
const beta = point("beta", "合成B", -40, 30);
const noResult = point("none", "勝敗なし", 500, null);

it("勝敗なしを除いて両軸の範囲を取り、描画順・座標・0差を保つ", () => {
  const zero = point("zero", "差ゼロ", 0, 0);
  render(<StatisticsScatterPlot entries={[alpha, noResult, beta, zero]} />);
  const svg = screen.getByRole("group", { name: /平均との差を示す散布図/ });
  const buttons = within(svg).getAllByRole("button");
  expect(buttons.map(button => button.getAttribute("aria-label"))).toEqual(["合成Aを選択", "合成Bを選択", "差ゼロを選択"]);
  const coordinates = buttons.map(button => {
    const circle = button.querySelector("circle");
    return [Number(circle?.getAttribute("cx")), Number(circle?.getAttribute("cy"))];
  });
  expect(coordinates[0][0]).toBeCloseTo(454.5);
  expect(coordinates[0][1]).toBeCloseTo(308.666667);
  expect(coordinates[1]).toEqual([82, 62]);
  expect(coordinates[2]).toEqual([380, 210]);
});

it("キーボードの選択を保持し、選択点が消えて再登場しても古い選択には戻らない", () => {
  const { rerender } = render(<StatisticsScatterPlot entries={[alpha, beta]} />);
  const button = screen.getByRole("button", { name: "合成Aを選択" });
  expect(button).toHaveAccessibleDescription(/採用率.*勝率/);
  fireEvent.keyDown(button, { key: "Enter" });
  expect(button).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("ポイントのカスタム")).toHaveValue("alpha");
  rerender(<StatisticsScatterPlot entries={[beta, alpha]} />);
  expect(screen.getByRole("button", { name: "合成Aを選択" })).toHaveAttribute("aria-pressed", "true");
  rerender(<StatisticsScatterPlot entries={[beta]} />);
  expect(screen.getByLabelText("ポイントのカスタム")).toHaveValue("");
  rerender(<StatisticsScatterPlot entries={[beta, alpha]} />);
  expect(screen.getByRole("button", { name: "合成Aを選択" })).toHaveAttribute("aria-pressed", "false");
  fireEvent.keyDown(screen.getByRole("button", { name: "合成Aを選択" }), { key: " " });
  expect(screen.getByLabelText("ポイントのカスタム")).toHaveValue("alpha");
  rerender(<StatisticsScatterPlot entries={[noResult]} />);
  expect(screen.getByText("勝敗データのあるカスタムがありません。")).toBeInTheDocument();
});


it("複数の散布図を表示しても各点の説明が他の図と混ざらない", () => {
  const other = point("alpha", "別の合成点", 20, 50);
  render(<><StatisticsScatterPlot entries={[alpha]} /><StatisticsScatterPlot entries={[other]} /></>);
  const first = screen.getByRole("button", { name: "合成Aを選択" });
  const second = screen.getByRole("button", { name: "別の合成点を選択" });
  expect(first.getAttribute("aria-describedby")).not.toBe(second.getAttribute("aria-describedby"));
  expect(first).toHaveAccessibleDescription(/採用率.*勝率.*-20/);
  expect(second).toHaveAccessibleDescription(/採用率.*勝率.*\+50/);
});

it("フォーカス中の点が消えたら選択欄に戻り、全点が消えたら空の説明へ移る", () => {
  const { rerender } = render(<StatisticsScatterPlot entries={[alpha, beta]} />);
  screen.getByRole("button", { name: "合成Aを選択" }).focus();
  rerender(<StatisticsScatterPlot entries={[beta]} />);
  expect(screen.getByLabelText("ポイントのカスタム")).toHaveFocus();
  screen.getByRole("button", { name: "合成Bを選択" }).focus();
  rerender(<StatisticsScatterPlot entries={[noResult]} />);
  expect(screen.getByText("勝敗データのあるカスタムがありません。")).toHaveFocus();
});

it("他の操作に移ったフォーカスを点が消えるときに奪わない", () => {
  const view = (entries: StatisticsCustomEntry[]) => <><button type="button">別の操作</button><StatisticsScatterPlot entries={entries} /></>;
  const { rerender } = render(view([alpha, beta]));
  screen.getByRole("button", { name: "合成Aを選択" }).focus();
  const other = screen.getByRole("button", { name: "別の操作" });
  other.focus();
  rerender(view([beta]));
  expect(other).toHaveFocus();
});

it("先にフォーカスを点から外した場合は、後日の更新で選択欄を強制しない", async () => {
  const { rerender } = render(<StatisticsScatterPlot entries={[alpha, beta]} />);
  const point = screen.getByRole("button", { name: "合成Aを選択" });
  point.focus();
  point.blur();
  await Promise.resolve();
  rerender(<StatisticsScatterPlot entries={[beta]} />);
  expect(document.body).toHaveFocus();
});
