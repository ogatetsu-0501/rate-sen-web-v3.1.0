import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PersonalAnalyticsDashboard } from "../components/PersonalAnalyticsDashboard";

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
