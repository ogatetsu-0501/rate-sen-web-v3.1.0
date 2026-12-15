import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PersonalAnalyticsDashboard } from "../components/PersonalAnalyticsDashboard";
import { personalResultsFixture } from "../../personal-results/test/fixtures/personalResults";

afterEach(cleanup);

function renderAnalytics() {
  render(<PersonalAnalyticsDashboard
    personalData={{ playerId: "synthetic", tournaments: [] }}
    parts={{ version: 1, "updated-at": "", categories: [], parts: [] }}
    playerNames={new Map()}
    partNames={new Map()}
  />);
}

it("試合区分は表示候補だけで変更し、条件リセットで全試合に戻る", () => {
  renderAnalytics();
  const phase = screen.getByRole("combobox", { name: "試合区分" });
  fireEvent.change(phase, { target: { value: "final" } });
  expect(phase).toHaveValue("final");
  fireEvent.change(phase, { target: { value: "unknown" } });
  expect(phase).toHaveValue("final");
  fireEvent.click(screen.getByRole("button", { name: "条件をリセット" }));
  expect(phase).toHaveValue("all");
});

it("レートの候補外入力は指定範囲を解除せず、対象外とリセットも選べる", () => {
  renderAnalytics();
  const ratings = screen.getByRole("combobox", { name: "相手の大会開始レート" });
  fireEvent.change(ratings, { target: { value: "custom" } });
  const minimum = screen.getByRole("textbox", { name: "最低" });
  fireEvent.change(minimum, { target: { value: "1450" } });
  fireEvent.change(ratings, { target: { value: "unknown" } });
  expect(ratings).toHaveValue("custom");
  expect(screen.getByRole("textbox", { name: "最低" })).toHaveValue("1450");

  fireEvent.change(ratings, { target: { value: "unrated" } });
  expect(ratings).toHaveValue("unrated");
  expect(screen.queryByRole("textbox", { name: "最低" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "条件をリセット" }));
  expect(ratings).toHaveValue("all");
});

it("絞り込みで消えた対戦相手の詳細は、条件リセット後に勝手に開き直さない", () => {
  render(<PersonalAnalyticsDashboard
    personalData={personalResultsFixture}
    parts={{ version: 1, "updated-at": "", categories: [], parts: [] }}
    playerNames={new Map([["player-b", "合成の対戦相手"]])}
    partNames={new Map()}
  />);
  const opponentRow = screen.getByRole("rowheader", { name: "合成の対戦相手" }).closest("tr")!;
  const details = opponentRow.querySelector("button")!;
  fireEvent.click(details);
  expect(details).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("heading", { name: "合成の対戦相手" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("開始日"), { target: { value: "2026-12-31" } });
  expect(screen.getByText("現在の条件に該当する対戦はありません。")).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "合成の対戦相手" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "条件をリセット" }));
  const restored = screen.getByRole("rowheader", { name: "合成の対戦相手" }).closest("tr")!;
  expect(restored.querySelector("button")).toHaveAttribute("aria-pressed", "false");
  expect(screen.queryByRole("heading", { name: "合成の対戦相手" })).not.toBeInTheDocument();
});

it("構成分析のタブは左右・Home・Endで移動し、既存の集計領域を表示する", () => {
  renderAnalytics();
  const tabs = screen.getAllByRole("tab");
  expect(tabs).toHaveLength(6);
  const selected = tabs.find(tab => tab.getAttribute("aria-selected") === "true")!;
  function confirmPanel(tab: HTMLElement) {
    const panel = screen.getByRole("tabpanel", { name: tab.textContent ?? "" });
    expect(tab).toHaveFocus();
    expect(tab).toHaveAttribute("aria-selected", "true");
    expect(tab).toHaveAttribute("tabindex", "0");
    expect(tab).toHaveAttribute("aria-controls", panel.id);
    expect(panel).toHaveAttribute("aria-labelledby", tab.id);
    expect(panel).toHaveAttribute("tabindex", "0");
    expect(panel.querySelectorAll(".personal-analytics-trend-card")).toHaveLength(4);
  }

  selected.focus();
  expect(tabs.filter(tab => tab.tabIndex === 0)).toEqual([selected]);
  fireEvent.keyDown(selected, { key: "Home" });
  confirmPanel(tabs[0]);
  fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
  confirmPanel(tabs[5]);
  fireEvent.keyDown(tabs[5], { key: "ArrowRight" });
  confirmPanel(tabs[0]);
  fireEvent.keyDown(tabs[0], { key: "End" });
  confirmPanel(tabs[5]);
  fireEvent.click(tabs[1]);
  expect(screen.getByRole("tabpanel", { name: tabs[1].textContent ?? "" })).toBeInTheDocument();
  expect(tabs.filter(tab => tab.tabIndex === 0)).toEqual([tabs[1]]);
});

it.each([[98, 98], [99, 99], [100, 99]])("最低試合数に%dを入力すると%dになる", (input, expected) => {
  renderAnalytics();
  const field = screen.getByRole("spinbutton", { name: "傾向の最低試合数" });
  expect(field).toHaveAttribute("max", "99");
  fireEvent.change(field, { target: { value: String(input) } });
  expect(field).toHaveValue(expected);
});
