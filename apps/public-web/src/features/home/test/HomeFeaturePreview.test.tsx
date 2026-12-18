import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PublicStatisticsData } from "@shared/types";
import { HomeFeaturePreview } from "../HomeFeaturePreview";

const statistics: PublicStatisticsData = {
  version: 1,
  "generated-at": "",
  settings: { tournament: 10, month: 10, cumulative: 10 },
  tournaments: [],
  months: [],
  cumulative: {
    "scope-type": "cumulative",
    "scope-key": "all",
    label: "累計",
    "participant-entry-count": 10,
    "registered-entry-count": 10,
    "registered-bey-count": 30,
    "coverage-rate": 100,
    "match-count": 20,
    parts: [
      {
        key: "lock-chip",
        label: "ロックチップ",
        "sort-order": 1,
        "denominator-label": "ロックチップ採用者を100%として算出",
        rows: [
          { key: "lock:plastic", name: "プラロックチップ", "adoption-count": 10, "adoption-denominator": 10, "adoption-rate": 100, wins: 0, losses: 0, "match-count": 0, "win-rate": null },
        ],
        "sub-rows": [
          { key: "lock-1", name: "ロックA", "adoption-count": 2, "adoption-denominator": 10, "adoption-rate": 20, wins: 0, losses: 0, "match-count": 0, "win-rate": null },
        ],
      },
      {
        key: "blade",
        label: "ブレード",
        "sort-order": 2,
        "denominator-label": "テスト",
        rows: [
          { key: "p1", name: "ブレードA", "adoption-count": 8, "adoption-denominator": 10, "adoption-rate": 80, wins: 6, losses: 2, "match-count": 8, "win-rate": 75 },
          { key: "p2", name: "ブレードB", "adoption-count": 7, "adoption-denominator": 10, "adoption-rate": 70, wins: 4, losses: 3, "match-count": 7, "win-rate": 57.1 },
          { key: "p3", name: "ブレードC", "adoption-count": 6, "adoption-denominator": 10, "adoption-rate": 60, wins: 3, losses: 3, "match-count": 6, "win-rate": 50 },
        ],
      },
    ],
    customs: [{
      type: "blade-bit",
      label: "ブレード × ビット",
      "top-limit": 10,
      "average-adoption-rate": 0,
      "overall-win-rate": 50,
      ranking: [
        { key: "c1", name: "A × X", parts: ["A", "X"], "adoption-count": 4, "adoption-denominator": 10, "adoption-rate": 40, wins: 4, losses: 1, "match-count": 5, "win-rate": 80, "adoption-delta": 0, "win-rate-delta": 30 },
        { key: "c2", name: "B × Y", parts: ["B", "Y"], "adoption-count": 3, "adoption-denominator": 10, "adoption-rate": 30, wins: 3, losses: 2, "match-count": 5, "win-rate": 60, "adoption-delta": 0, "win-rate-delta": 10 },
        { key: "c3", name: "C × Z", parts: ["C", "Z"], "adoption-count": 2, "adoption-denominator": 10, "adoption-rate": 20, wins: 2, losses: 3, "match-count": 5, "win-rate": 40, "adoption-delta": 0, "win-rate-delta": -10 },
      ],
      scatter: [],
    }],
  },
};

describe("HomeFeaturePreview", () => {
  it("トップからランキング・大会履歴・統計・ツール・マイページへ入れる", () => {
    const onNavigate = vi.fn();
    render(
      <HomeFeaturePreview
        ranking={[
          { "player-id": "p1", rating: 1700, "rating-change": 10 },
          { "player-id": "p2", rating: 1650, "rating-change": 5 },
          { "player-id": "p3", rating: 1600, "rating-change": 0 },
        ]}
        tournaments={[{
          "tournament-id": "t1",
          "tournament-name": "直近大会",
          "held-on": "2026-10-01",
          month: "2026-10",
          "participant-ids": ["p1", "p2", "p3", "p4"],
          "top-four": ["p1", "p2", "p3", "p4"],
        }]}
        statistics={statistics}
        playerNames={new Map([
          ["p1", "一郎"], ["p2", "二郎"], ["p3", "三郎"], ["p4", "四郎"],
        ])}
        onNavigate={onNavigate}
      />,
    );

    expect(screen.getByText("1700")).toBeInTheDocument();
    expect(screen.getByText("直近大会")).toBeInTheDocument();
    expect(screen.getByText("ブレードA")).toBeInTheDocument();
    expect(screen.queryByText("プラロックチップ")).not.toBeInTheDocument();
    expect(screen.getByText("A × X")).toBeInTheDocument();
    const sample = within(screen.getByRole("table", { name: "8人6戦総当たり表サンプル" }));
    expect(sample.getAllByRole("cell", { name: "対戦なし" })).toHaveLength(16);
    expect(sample.getAllByRole("cell", { name: "対戦あり" })).toHaveLength(48);
    expect(sample.getAllByRole("rowheader")).toHaveLength(8);

    fireEvent.click(screen.getByRole("button", { name: /ランキングを詳しく見る/ }));
    fireEvent.click(screen.getByRole("button", { name: /総当たり表の作成はこちら/ }));
    fireEvent.click(screen.getByRole("button", { name: /入賞者ログインはこちらから/ }));

    expect(onNavigate).toHaveBeenNthCalledWith(1, "ranking");
    expect(onNavigate).toHaveBeenNthCalledWith(2, "tools");
    expect(onNavigate).toHaveBeenNthCalledWith(3, "personal-results");
  });

  it("勝率未集計の行を除いて表示順を整え、元のランキングは並べ替えない", () => {
    const data = structuredClone(statistics);
    const custom = data.cumulative!.customs[0];
    const [first, second, third] = custom.ranking;
    const unplayed = { ...first, key: "unplayed", name: "未集計", "win-rate": null, "match-count": 0 };
    const source = [third, unplayed, second, first];
    Object.freeze(source);
    custom.ranking = source;

    render(<HomeFeaturePreview ranking={[]} tournaments={[]} statistics={data} playerNames={new Map()} onNavigate={vi.fn()} />);
    expect(screen.getByText("ランキングデータはまだありません。")).toBeInTheDocument();

    const high = screen.getByText("A × X");
    const low = screen.getByText("C × Z");
    expect(high.compareDocumentPosition(low) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(high.closest("section") ?? document.body).queryByText("未集計")).not.toBeInTheDocument();
    expect(custom.ranking.map(row => row.key)).toEqual(["c3", "unplayed", "c2", "c1"]);
  });
});

it.each([2, 3, 4])("ランキングが%d名でも同率を含む先頭3名までを表示する", (count) => {
  const ranking = [1700, 1600, 1500, 1500].slice(0, count).map((rating, index) => ({
    "player-id": `p-${index + 1}`, rating, "rating-change": 0,
  }));
  render(<HomeFeaturePreview ranking={ranking} playerNames={new Map()} tournaments={[]} statistics={statistics} onNavigate={vi.fn()} />);
  const card = screen.getByRole("heading", { name: "レートランキング" }).closest("article")!;
  const rows = within(card).getAllByRole("listitem");
  expect(rows.map(row => row.querySelector("strong")?.textContent)).toEqual(["p-1", "p-2", "p-3"].slice(0, count));
});
