import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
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

it("同じ入力で戦績表を再構築せず、公開名とパーツ名の変更はそれぞれ反映する", () => {
  const playerNames = new Map([["player-b", "合成の対戦相手"]]);
  const partNames = new Map([["blade-a", "合成パーツ"]]);
  const readPlayer = vi.spyOn(playerNames, "get");
  const readPart = vi.spyOn(partNames, "get");
  const view = (players = playerNames, parts = partNames) =>
    <PersonalResultsSections data={personalResultsFixture} playerNames={players} partNames={parts} />;

  const { container, rerender } = render(view());
  const html = container.innerHTML;
  expect(readPlayer).toHaveBeenCalled();
  expect(readPart).toHaveBeenCalled();
  readPlayer.mockClear();
  readPart.mockClear();
  rerender(view());
  expect(container.innerHTML).toBe(html);
  expect(readPlayer).not.toHaveBeenCalled();
  expect(readPart).not.toHaveBeenCalled();

  const updatedPlayers = new Map([["player-b", "変更後の対戦相手"]]);
  rerender(view(updatedPlayers));
  expect(container).toHaveTextContent("変更後の対戦相手");
  expect(container).not.toHaveTextContent("合成の対戦相手");
  rerender(view(updatedPlayers, new Map([["blade-a", "変更後のパーツ"]])));
  expect(container).toHaveTextContent("変更後のパーツ");
  expect(container).not.toHaveTextContent("合成パーツ");
});

it("順位なしと変動ゼロを区別し、パーツ名は未登録の場合だけ部品IDで補う", () => {
  const data = structuredClone(personalResultsFixture);
  const tournament = data.tournaments[0];
  tournament.index["top-four"] = [];
  tournament.publicData["placement-player-ids"] = [];
  tournament.publicData.ratings[0]["rating-change"] = 0;
  const playerNames = new Map<string, string>();
  const view = (partNames: Map<string, string>) =>
    <PersonalResultsSections data={data} playerNames={playerNames} partNames={partNames} />;

  const { rerender } = render(view(new Map()));
  const rating = screen.getByRole("heading", { name: "レート推移" }).closest("section")!;
  const row = within(rating).getByRole("rowheader", { name: "大会2" }).closest("tr")!;
  expect(within(row).getByText("—")).toBeInTheDocument();
  expect(within(row).getByText("±0")).toBeInTheDocument();

  const parts = screen.getByRole("heading", { name: "自分の採用パーツ" }).closest("section")!;
  expect(within(parts).getByRole("rowheader", { name: "blade-a" })).toBeInTheDocument();
  rerender(view(new Map([["blade-a", ""]])));
  expect(within(parts).getByRole("rowheader", { name: "" })).toBeEmptyDOMElement();
  expect(within(parts).queryByText("blade-a")).not.toBeInTheDocument();
});
