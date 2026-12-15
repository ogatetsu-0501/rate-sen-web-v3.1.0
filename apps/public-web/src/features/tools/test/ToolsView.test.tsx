import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { emptyStatisticsData, type PublicDataBundle } from "../../../lib/publicData";
import { ToolsView } from "../ToolsView";

const SYNTHETIC_DATA: PublicDataBundle = {
  players: { version: 1, "generated-at": "", players: [] },
  ranking: [],
  "rating-state": { version: 1, "last-tournament-id": "", "updated-at": "", players: {} },
  parts: { version: 1, "updated-at": "", categories: [], parts: [] },
  tournaments: { version: 1, "generated-at": "", tournaments: [] },
  notices: { version: 1, "generated-at": "", notices: [] },
  statistics: emptyStatisticsData(),
};

afterEach(cleanup);

it("表示中の人数・試合数を選べ、人数の変更時に既定試合数へ戻る", () => {
  render(<ToolsView roster={{ players: SYNTHETIC_DATA.players, retry: async () => {} }} />);
  const participants = screen.getByRole("combobox", { name: /^参加人数/ });
  const matches = screen.getByRole("combobox", { name: /^1人あたりの試合数/ });
  expect(participants).toHaveValue("6");
  expect(matches).toHaveValue("5");

  fireEvent.change(participants, { target: { value: "8" } });
  expect(matches).toHaveValue("6");
  fireEvent.change(matches, { target: { value: "7" } });
  expect(matches).toHaveValue("7");
  fireEvent.change(participants, { target: { value: "2" } });
  expect(matches).toHaveValue("1");
  expect(screen.getByRole("region", { name: "総当たり表プレビュー" })).toBeInTheDocument();
});

it.each(["participants", "matches"] as const)("候補外の %s では以前の選択と印刷プレビューを保つ", (control) => {
  render(<ToolsView roster={{ players: SYNTHETIC_DATA.players, retry: async () => {} }} />);
  const participants = screen.getByRole("combobox", { name: /^参加人数/ });
  const matches = screen.getByRole("combobox", { name: /^1人あたりの試合数/ });
  const print = screen.getByRole("button", { name: "A4横で印刷・PDF保存" });
  fireEvent.change(participants, { target: { value: "8" } });
  fireEvent.change(matches, { target: { value: "7" } });

  fireEvent.change(control === "participants" ? participants : matches, { target: { value: "99" } });
  expect(participants).toHaveValue("8");
  expect(matches).toHaveValue("7");
  expect(print).toBeEnabled();
  expect(screen.getByRole("region", { name: "総当たり表プレビュー" })).toBeInTheDocument();
});
