import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { BattleAnalysisBatchList } from "../BattleAnalysisBatchList";
import type { BattleAnalysisBatch } from "../types";

it.each([
  { count: 11, steps: [11] },
  { count: 12, steps: [12] },
  { count: 13, steps: [12, 13] },
  { count: 25, steps: [12, 24, 25] },
])("登録データ$count件を新しい順に12件ずつ表示する", ({ count, steps }) => {
  const batches = Array.from({ length: count }, (_, index): BattleAnalysisBatch => ({
    version: 1, "owner-id": "fixture", "batch-id": `batch-${index}`,
    "created-at": `2026-12-${String(index + 1).padStart(2, "0")}T12:00:00Z`,
    "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
    "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
    events: Array.from({ length: 50 }, () => ({ side: "left" as const, finish: "spin" as const })),
  }));
  const dates = batches.map(batch => batch["created-at"].split("T")[0]).reverse();
  render(<BattleAnalysisBatchList
    batches={batches}
    parts={{ version: 1, "updated-at": "", categories: [], parts: [] }}
    targetPoints={null}
    loadState={{ status: "ready" }}
    onRetry={vi.fn()}
  />);
  for (const visible of steps) {
    const cards = screen.getAllByRole("listitem");
    expect(cards.map(card => within(card).getByText(/登録日：/).textContent)).toEqual(
      dates.slice(0, visible).map(date => `登録日：${date}　記録数：50件`),
    );
    if (visible < count) {
      fireEvent.click(screen.getByRole("button", { name: "さらに12件表示" }));
    } else {
      expect(screen.queryByRole("button", { name: /さらに/ })).not.toBeInTheDocument();
    }
  }
});

it("読み込みに失敗したときに空の一覧と誤表示せず、再試行できる", () => {
  const retry = vi.fn();
  const props = {
    parts: { version: 1, "updated-at": "", categories: [], parts: [] },
    targetPoints: null, onRetry: retry, batches: [],
  };
  const { rerender } = render(<BattleAnalysisBatchList {...props}
    loadState={{ status: "unavailable", error: "詳細対戦一覧のJSONを取得できません。" }} />);
  expect(screen.queryByText("登録済みの対戦記録はありません。")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "登録データを再読み込み" }));
  expect(retry).toHaveBeenCalledOnce();
  rerender(<BattleAnalysisBatchList {...props} loadState={{ status: "ready" }} />);
  expect(screen.getByText("登録済みの対戦記録はありません。")).toBeInTheDocument();
});
