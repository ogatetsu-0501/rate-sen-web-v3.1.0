import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ThreeBeyOrderResults } from "../ThreeBeyOrderResults";
import { packThreeBeyRows } from "../threeBeyRowTransfer";
import type { ThreeBeyDecks, ThreeBeyDisplayAnalysis, ThreeBeyStrategyComparison } from "../types";

const orders = Array.from({ length: 21 }, (_, index) => [Math.floor(index / 9), Math.floor(index / 3) % 3, index % 3]);
const decks: ThreeBeyDecks = {
  own: Array.from({ length: 3 }, () => ({ parts: [] })),
  opponent: Array.from({ length: 3 }, () => ({ parts: [] })),
};
const analysis: ThreeBeyDisplayAnalysis = {
  matchups: [],
  "missing-pair-count": 0,
  "own-rankings": orders.map(order => ({
    "own-order": order, "average-win-rate": 50, "worst-win-rate": 40, "best-win-rate": 60,
    "worst-opponent-order": [0, 1, 2], "best-opponent-order": [2, 1, 0],
  })),
  "all-rows": packThreeBeyRows([]),
};

function view(own: number, opponent: number) {
  const mixed = (count: number) => orders.slice(0, count).map(order => ({ order, probability: 1 / count }));
  const comparison: ThreeBeyStrategyComparison = {
    equilibrium: { "own-probabilities": [1], "opponent-probabilities": [1], "own-win-rate": 50, "exploitability-points": 0 },
    "own-nash-orders": mixed(own),
    "opponent-nash-orders": mixed(opponent),
    "own-nash-vs-random": { "own-win-rate": 50 },
    "random-vs-opponent-nash": { "own-win-rate": 50 },
    "own-best-response-vs-opponent-top": { "opponent-count": 1, "own-order": [0, 1, 2], "own-win-rate": 60 },
  };
  return render(<ThreeBeyOrderResults analysis={analysis} nashBasis={comparison} strategyComparison={comparison}
    decks={decks} beyText={() => "合成ベイ"} ownOrderCount={21} combinationCount={21 ** 2}
    opponentTopCount={1} opponentTopCountInput="1" setOpponentTopCountInput={vi.fn()} />);
}

it("自分と相手の完全ランダムを同じ候補数で示し、上位の確率比とは区別する", () => {
  view(11, 11);
  const ownNash = screen.getByRole("row", { name: /自分：ナッシュ均衡／相手：完全ランダム/ });
  const ownRandom = screen.getByRole("row", { name: /自分：完全ランダム／相手：ナッシュ均衡/ });
  const bestResponse = screen.getByRole("row", { name: /自分：最適応答／相手：均衡上位/ });
  expect(within(ownNash).getAllByRole("cell")[1]).toHaveTextContent("全21通りを均等抽選");
  expect(within(ownRandom).getAllByRole("cell")[0]).toHaveTextContent("全21通りを均等抽選");
  expect(within(bestResponse).getAllByRole("cell")[1]).toHaveTextContent("上位1通りを均衡確率の比率で選択");
});

it("均衡出し順は双方10件なら展開ボタンを出さない", () => {
  view(10, 10);
  expect(screen.queryByRole("button", { name: "均衡出し順をすべて表示" })).not.toBeInTheDocument();
});

it.each([[11, 10, "自分"], [10, 11, "相手"]] as const)("均衡候補が%s/%s件なら各上位10件と全件を切り替える", (own, opponent, side) => {
  view(own, opponent);
  const table = screen.getByRole("columnheader", { name: "均衡出し順" }).closest("table")!;
  const rowsFor = () => within(table).getAllByRole("rowheader", { name: side });
  expect(rowsFor()).toHaveLength(10);
  fireEvent.click(screen.getByRole("button", { name: "均衡出し順をすべて表示" }));
  expect(rowsFor()).toHaveLength(11);
  fireEvent.click(screen.getByRole("button", { name: "均衡出し順を上位10件に戻す" }));
  expect(rowsFor()).toHaveLength(10);
});

it("相手ランダム時の順位は初回10、次に20、最後の1通りまで表示する", () => {
  view(11, 11);
  const table = screen.getByRole("columnheader", { name: "平均勝率" }).closest("table")!;
  const count = () => within(table).getAllByRole("rowheader").length;
  expect(count()).toBe(10);
  fireEvent.click(screen.getByRole("button", { name: "さらに10通り表示（残り11通り）" }));
  expect(count()).toBe(20);
  fireEvent.click(screen.getByRole("button", { name: "さらに10通り表示（残り1通り）" }));
  expect(count()).toBe(21);
  expect(screen.queryByRole("button", { name: /さらに10通り表示/ })).not.toBeInTheDocument();
});
