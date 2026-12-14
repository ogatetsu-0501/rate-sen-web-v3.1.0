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
