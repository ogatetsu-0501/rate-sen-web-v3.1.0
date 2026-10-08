import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PublicStatisticsData } from "@shared/types";
import { StatisticsView } from "../StatisticsView";

const statistics: PublicStatisticsData = {
  version: 1,
  "generated-at": "2026-10-08T01:00:00Z",
  settings: { tournament: 5, month: 10, cumulative: 20 },
  tournaments: [{
    "scope-type": "tournament",
    "scope-key": "t-1",
    label: "2026-10-08｜テスト大会",
    "participant-entry-count": 2,
    "registered-entry-count": 2,
    "registered-bey-count": 6,
    "coverage-rate": 100,
    "match-count": 1,
    parts: [
      {
        key: "lock-chip",
        label: "ロックチップ",
        "sort-order": 1,
        "denominator-label": "統計対象の参加枠を100%として算出",
        rows: [
          {
            key: "lock:plastic",
            name: "プラロックチップ",
            "adoption-count": 2,
            "adoption-denominator": 2,
            "adoption-rate": 100,
            wins: 2,
            losses: 2,
            "match-count": 4,
            "win-rate": 50,
            "usage-count": 4,
            "usage-denominator": 6,
            "usage-share": 66.7,
            "usage-label": "ロックチップ全体",
          },
        ],
      },
      {
        key: "blade",
        label: "ブレード",
        "sort-order": 2,
        "denominator-label": "統計対象の参加枠を100%として算出",
        rows: [{
          key: "Bl-1",
          name: "ブレードA",
          "adoption-count": 1,
          "adoption-denominator": 2,
          "adoption-rate": 50,
          wins: 1,
          losses: 0,
          "match-count": 1,
          "win-rate": 100,
        }],
      },
    ],
    customs: [
      {
        type: "blade-bit",
        label: "ブレード × ビット",
        "top-limit": 5,
        "average-adoption-rate": 50,
        "overall-win-rate": 50,
        ranking: [{
          key: "custom-1",
          name: "プラロックチップ / ブレードA / R",
          parts: ["プラロックチップ", "ブレードA", "R"],
          "adoption-count": 1,
          "adoption-denominator": 2,
          "adoption-rate": 50,
          wins: 1,
          losses: 0,
          "match-count": 1,
          "win-rate": 100,
          "adoption-delta": 0,
          "win-rate-delta": 50,
        }],
        scatter: [{
          key: "custom-1",
          name: "プラロックチップ / ブレードA / R",
          parts: ["プラロックチップ", "ブレードA", "R"],
          "adoption-count": 1,
          "adoption-denominator": 2,
          "adoption-rate": 50,
          wins: 1,
          losses: 0,
          "match-count": 1,
          "win-rate": 100,
          "adoption-delta": 0,
          "win-rate-delta": 50,
        }],
      },
      {
        type: "blade-ratchet",
        label: "ブレード × ラチェット",
        "top-limit": 5,
        "average-adoption-rate": 0,
        "overall-win-rate": null,
        ranking: [],
        scatter: [],
      },
      {
        type: "blade-ratchet-bit",
        label: "ブレード × ラチェット × ビット",
        "top-limit": 5,
        "average-adoption-rate": 0,
        "overall-win-rate": null,
        ranking: [],
        scatter: [],
      },
    ],
  }],
  months: [],
  cumulative: null,
};

describe("StatisticsView", () => {
  it("採用率・プラロック使用シェア・カスタムランキングと散布図を表示する", () => {
    render(<StatisticsView statistics={statistics} />);

    expect(screen.getByRole("heading", { name: "統計" })).toBeInTheDocument();
    expect(screen.getByText("プラロックチップ")).toBeInTheDocument();
    expect(screen.getByText("66.7%")).toBeInTheDocument();
    expect(screen.getAllByText("プラロックチップ / ブレードA / R")).toHaveLength(2);
    expect(screen.getByRole("img", { name: "カスタム採用率と勝率の平均との差を示す散布図" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "ブレード × ラチェット" }));
    expect(screen.getByText("対象カスタムがありません。")).toBeInTheDocument();
  });
});
