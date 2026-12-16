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

it("一部の旧履歴が読めなくても正常なカードを表示し、すべて空とは表示しない", () => {
  const batch: BattleAnalysisBatch = {
    version: 1, "owner-id": "fixture", "created-at": "2026-12-01T12:00:00Z",
    "left-bey": { parts: ["Bl-A"] }, "right-bey": { parts: ["Bl-B"] },
    events: Array.from({ length: 50 }, () => ({ side: "left", finish: "spin" })),
  };
  const props = {
    parts: { version: 1, "updated-at": "", categories: [], parts: [] },
    targetPoints: null, onRetry: vi.fn(),
  };
  const { rerender } = render(<BattleAnalysisBatchList {...props} batches={[batch]}
    loadState={{ status: "ready", hasUnreadableArchiveRows: true }} />);
  expect(screen.getByRole("status")).toHaveTextContent("保存や再公開は不要");
  expect(screen.getByRole("button", { name: "対戦カード：Bl-A vs Bl-B" })).toBeInTheDocument();
  rerender(<BattleAnalysisBatchList {...props} batches={[]}
    loadState={{ status: "ready", hasUnreadableArchiveRows: true }} />);
  expect(screen.queryByText("登録済みの対戦記録はありません。")).not.toBeInTheDocument();
  rerender(<BattleAnalysisBatchList {...props} batches={[]} loadState={{ status: "ready" }} />);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(screen.getByText("登録済みの対戦記録はありません。")).toBeInTheDocument();
});
