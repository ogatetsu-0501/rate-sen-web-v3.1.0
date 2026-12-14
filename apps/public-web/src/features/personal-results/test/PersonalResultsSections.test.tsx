import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { personalResultsFixture } from "./fixtures/personalResults";
import { PersonalResultsSections } from "../PersonalResultsSections";

it("レート・試合・採用パーツを同じ選手のデータで表示し、空データへ切り替えても以前の値は残さない", () => {
  const playerNames = new Map([["player-b", "合成の対戦相手"]]);
  const partNames = new Map([["blade-a", "本人の合成ブレード"], ["opponent-only", "相手専用の合成パーツ"]]);
  const view = (data: typeof personalResultsFixture) =>
    <PersonalResultsSections data={data} playerNames={playerNames} partNames={partNames} />;

  const { rerender } = render(view(personalResultsFixture));
  const rating = screen.getByRole("heading", { name: "レート推移" }).closest("section")!;
  const history = screen.getByRole("heading", { name: "過去の戦績" }).closest("section")!;
  const adoption = screen.getByRole("heading", { name: "自分の採用パーツ" }).closest("section")!;
  expect(within(history).getByText("大会2")).toBeInTheDocument();
  expect(within(rating).getByText("1540")).toBeInTheDocument();
  expect(within(adoption).getByRole("rowheader", { name: "本人の合成ブレード" }).closest("tr")).toHaveTextContent("66.7%");
  expect(within(adoption).queryByText("相手専用の合成パーツ")).not.toBeInTheDocument();

  rerender(view({ playerId: "no-record", tournaments: [] }));
  expect(within(rating).getByText("レート履歴はまだありません。")).toBeInTheDocument();
  expect(within(history).getByText("戦績はまだありません。")).toBeInTheDocument();
  expect(within(adoption).getByText("ベイ登録データはまだありません。")).toBeInTheDocument();
  expect(screen.queryByText("1540")).not.toBeInTheDocument();
  expect(screen.queryByText("本人の合成ブレード")).not.toBeInTheDocument();
});
