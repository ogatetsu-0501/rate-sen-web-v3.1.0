import { Profiler } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PublicStatisticsData } from "@shared/types";
import { StatisticsCustomCards } from "../components/StatisticsCustomCards";
import { StatisticsPartCard } from "../components/StatisticsPartCard";
import { StatisticsView } from "../StatisticsView";
import * as displayFormat from "../statisticsDisplayFormat";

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
        "denominator-label": "ロックチップ採用者を100%として算出",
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
        "denominator-label": "",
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
    render(<StatisticsView statistics={statistics} viewer={null} />);

    expect(screen.getByRole("heading", { name: "統計" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "採用率上位パーツ" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "ブレード × ビットの勝率上位" })).toBeInTheDocument();
    expect(screen.getByText("プラロックチップ")).toBeInTheDocument();
    expect(screen.getByText("66.7%")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "プラロックチップ / ブレードA / R" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "カスタム採用率と勝率の平均との差を示す散布図" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("ポイントのカスタム"), { target: { value: "custom-1" } });
    expect(screen.getByRole("button", { name: "プラロックチップ / ブレードA / Rを選択" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("採用率平均との差")).toBeInTheDocument();

    const customFilters = within(screen.getByRole("group", { name: "カスタム集計種類" }));
    const bladeRatchet = customFilters.getByRole("button", { name: "ブレード × ラチェット" });
    expect(bladeRatchet).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(bladeRatchet);
    expect(bladeRatchet).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("対象カスタムがありません。")).toBeInTheDocument();
  });

  it("カスタム種類だけを替えてもパーツ表を描き直さず、新しい期間と公開値は表示する", () => {
    const percent = vi.spyOn(displayFormat, "percent");
    const tournament = statistics.tournaments[0];
    const month = structuredClone(tournament);
    month["scope-type"] = "month";
    month["scope-key"] = "2026-10";
    month.label = "2026-10";
    month.parts[0].rows[0]["usage-share"] = 73.4;
    const data = { ...statistics, months: [month] };

    try {
      const { rerender } = render(<StatisticsView statistics={data} viewer={null} />);
      const row = screen.getByRole("row", { name: /プラロックチップ/ });
      expect(within(row).getByText("66.7%")).toBeInTheDocument();
      const table = row.closest("table")!;
      fireEvent.click(within(table).getByRole("button", { name: "勝率" }));
      expect(within(table).getByRole("columnheader", { name: "勝率" })).toHaveAttribute("aria-sort", "descending");
      percent.mockClear();

      const customFilters = within(screen.getByRole("group", { name: "カスタム集計種類" }));
      fireEvent.click(customFilters.getByRole("button", { name: "ブレード × ラチェット" }));
      expect(screen.getByText("対象カスタムがありません。")).toBeInTheDocument();
      expect(percent).not.toHaveBeenCalledWith(66.7);
      expect(within(table).getByRole("columnheader", { name: "勝率" })).toHaveAttribute("aria-sort", "descending");

      fireEvent.click(screen.getByRole("button", { name: "月別" }));
      expect(within(row).getByText("73.4%")).toBeInTheDocument();
      const refreshed = structuredClone(data);
      refreshed.months[0].parts[0].rows[0]["usage-share"] = 81.2;
      rerender(<StatisticsView statistics={refreshed} viewer={null} />);
      expect(within(row).getByText("81.2%")).toBeInTheDocument();
      expect(within(row).queryByText("73.4%")).not.toBeInTheDocument();
    } finally {
      percent.mockRestore();
    }
  });

  it("集計期間の選択を伝え、データのない期間には切り替えない", () => {
    const tournament = statistics.tournaments.at(0);
    if (!tournament) throw new Error("大会サンプルがありません");
    const withMonth: PublicStatisticsData = {
      ...statistics,
      months: [{ ...tournament, "scope-type": "month", "scope-key": "2026-10", label: "2026-10" }],
    };
    render(<StatisticsView statistics={withMonth} viewer={null} />);
    const filters = within(screen.getByRole("group", { name: "集計期間" }));
    const tournamentButton = filters.getByRole("button", { name: "大会別", pressed: true });
    const monthly = filters.getByRole("button", { name: "月別", pressed: false });
    expect(filters.getByRole("button", { name: "累計" })).toBeDisabled();
    fireEvent.click(monthly);
    expect(monthly).toHaveAttribute("aria-pressed", "true");
    expect(tournamentButton).toHaveAttribute("aria-pressed", "false");
  });

  it("集計期間を一度の画面更新で選び、選択が消えたら候補の先頭へ戻る", () => {
    const base = { ...statistics.tournaments[0], parts: [], customs: [] };
    const first = { ...base, "scope-key": "first", label: "合成大会A" };
    const second = { ...base, "scope-key": "second", label: "合成大会B" };
    const month = { ...base, "scope-type": "month" as const, "scope-key": "month", label: "合成月" };
    const data = { ...statistics, tournaments: [first, second], months: [month] };
    const commits = vi.fn();
    const view = (value: PublicStatisticsData) => (
      <Profiler id="statistics" onRender={commits}>
        <StatisticsView statistics={value} viewer={null} />
      </Profiler>
    );
    const { rerender } = render(view(data));
    expect(screen.getByRole("combobox", { name: "大会" })).toHaveValue("first");
    expect.soft(commits).toHaveBeenCalledTimes(1);

    const filters = within(screen.getByRole("group", { name: "集計期間" }));
    commits.mockClear();
    fireEvent.click(filters.getByRole("button", { name: "月別" }));
    expect(screen.getByRole("combobox", { name: "月" })).toHaveValue("month");
    expect.soft(commits).toHaveBeenCalledTimes(1);
    fireEvent.click(filters.getByRole("button", { name: "大会別" }));
    const tournamentSelect = screen.getByRole("combobox", { name: "大会" });
    expect(tournamentSelect).toHaveValue("first");
    fireEvent.change(tournamentSelect, { target: { value: "second" } });

    const revisedSecond = { ...second, label: "合成大会B・更新後" };
    rerender(view({ ...data, tournaments: [first, revisedSecond] }));
    expect(tournamentSelect).toHaveValue("second");
    expect(screen.getByRole("option", { name: "合成大会B・更新後", selected: true })).toBeInTheDocument();

    commits.mockClear();
    rerender(view({ ...data, tournaments: [first] }));
    expect(tournamentSelect).toHaveValue("first");
    expect.soft(commits).toHaveBeenCalledTimes(1);
    rerender(view({ ...data, tournaments: [revisedSecond, first] }));
    expect(tournamentSelect).toHaveValue("first");
  });

  it("大会別データがない場合も利用できる月別の統計を表示する", () => {
    const tournament = statistics.tournaments.at(0);
    if (!tournament) throw new Error("大会サンプルがありません");
    const data: PublicStatisticsData = {
      ...statistics,
      tournaments: [],
      months: [{ ...tournament, "scope-type": "month", "scope-key": "2026-10", label: "2026-10" }],
    };
    render(<StatisticsView statistics={data} viewer={null} />);
    const filters = within(screen.getByRole("group", { name: "集計期間" }));
    expect(filters.getByRole("button", { name: "月別", pressed: true })).toBeInTheDocument();
    expect(filters.getByRole("button", { name: "大会別" })).toBeDisabled();
    expect(screen.getByRole("option", { name: "2026-10" })).toBeInTheDocument();
  });

  it("累計だけでも表示し、選択した累計が消えたら月別へ切り替える", () => {
    const base = { ...statistics.tournaments[0], parts: [], customs: [] };
    const cumulative = { ...base, "scope-type": "cumulative" as const, "scope-key": "all", label: "合成累計" };
    const month = { ...base, "scope-type": "month" as const, "scope-key": "2026-10", label: "合成月" };
    const data = { ...statistics, tournaments: [], cumulative };
    const view = (value: PublicStatisticsData) => <StatisticsView statistics={value} viewer={null} />;
    const { rerender } = render(view(data));
    const filters = () => within(screen.getByRole("group", { name: "集計期間" }));
    expect(filters().getByRole("button", { name: "累計", pressed: true })).toBeEnabled();
    expect(filters().getByRole("button", { name: "月別" })).toBeDisabled();
    expect(screen.queryByRole("combobox", { name: /^(大会|月)$/ })).not.toBeInTheDocument();
    expect(screen.getByText("合成累計", { exact: true })).toBeInTheDocument();

    rerender(view({ ...data, months: [month] }));
    fireEvent.click(filters().getByRole("button", { name: "累計" }));
    rerender(view({ ...data, months: [month], cumulative: null }));
    expect(filters().getByRole("button", { name: "累計" })).toBeDisabled();
    expect(filters().getByRole("button", { name: "月別", pressed: true })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "月" })).toHaveValue("2026-10");

    rerender(view({ ...data, months: [month] }));
    expect(filters().getByRole("button", { name: "累計", pressed: true })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /^(大会|月)$/ })).not.toBeInTheDocument();

    rerender(view({ ...data, cumulative: null }));
    expect(screen.getByRole("heading", { name: "統計データはまだ公開されていません。" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "集計期間" })).not.toBeInTheDocument();
  });

  it("パーツ表を採用率優先で並べ、勝率順への切替と上位10件の折りたたみができる", () => {
    const rows = Array.from({ length: 12 }, (_, index) => ({
      key: `part-${index + 1}`,
      name: `テストパーツ${index + 1}`,
      "adoption-count": 12 - index,
      "adoption-denominator": 20,
      "adoption-rate": (12 - index) * 5,
      wins: index + 1,
      losses: 12 - index,
      "match-count": 13,
      "win-rate": (index + 1) * 5,
    }));
    const testStatistics: PublicStatisticsData = structuredClone(statistics);
    testStatistics.tournaments[0].parts = [{
      key: "blade",
      label: "ブレード",
      "sort-order": 1,
      "denominator-label": "",
      rows: [...rows].reverse(),
    }];

    render(<StatisticsView statistics={testStatistics} viewer={null} />);

    const table = screen.getByRole("table");
    let bodyRows = within(table).getAllByRole("row").slice(1);
    expect(within(bodyRows[0]).getByText("テストパーツ1")).toBeInTheDocument();
    expect(screen.queryByText("テストパーツ11")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "残り2件を表示" }));
    expect(screen.getByText("テストパーツ12")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /勝率/ }));
    bodyRows = within(table).getAllByRole("row").slice(1);
    expect(within(bodyRows[0]).getByText("テストパーツ12")).toBeInTheDocument();
  });
});

it("カスタム上位で100件の同率判定を一巡し、同率・勝率0・勝敗なしを区別する", () => {
  const group = statistics.tournaments[0].customs[0];
  const readAdoptionRate = vi.fn((value: number) => value);
  const entries = Array.from({ length: 100 }, (_, index) => {
    const fixture = {
      ...group.ranking[0],
      key: `fixture-${index}`,
      name: `合成カスタム ${index}`,
      "win-rate": index < 96 ? 100 : index < 98 ? null : 0,
    };
    return Object.defineProperty(fixture, "adoption-rate", { get: () => readAdoptionRate(50) });
  });
  const { container } = render(<StatisticsCustomCards customGroup={{ ...group, ranking: entries, scatter: [], "top-limit": 100 }} />);
  const ranks = Array.from(container.querySelectorAll(".statistics-custom-rank"), node => node.textContent);
  expect(ranks).toEqual([...Array.from({ length: 96 }, () => "01"), "97", "97", "99", "99"]);
  const [missingResult, zeroWin] = [96, 98].map(index => screen.getByText(`合成カスタム ${index}`).closest("li")!);
  expect(within(missingResult).getByText("—")).toBeInTheDocument();
  expect(within(zeroWin).getByText("0.0%")).toBeInTheDocument();
  // 各行の表示も含め、比較による同じ値の繰り返し取得がないことを確認する。
  expect(readAdoptionRate).toHaveBeenCalledTimes(298);
});

it("使用シェア0は内訳だけにあっても列を表示し、未収録なら列を表示しない", () => {
  const section = statistics.tournaments[0].parts[1];
  const share = { ...section.rows[0], key: "detail", name: "合成内訳", "usage-share": 0 };
  const view = (withShare: boolean) => <StatisticsPartCard label="合成" sections={withShare
    ? [{ ...section, "sub-rows": [share] }]
    : [section]} />;
  const { rerender } = render(view(true));
  expect(screen.getByRole("columnheader", { name: "使用シェア" })).toBeInTheDocument();
  expect(within(screen.getByRole("row", { name: /合成内訳/ })).getByText("0.0%")).toBeInTheDocument();
  rerender(view(false));
  expect(screen.queryByRole("columnheader", { name: "使用シェア" })).not.toBeInTheDocument();
});

it("パーツ表と内訳の開閉ボタンにフォーカスを保ち、展開状態を個別に伝える", () => {
  const section = statistics.tournaments[0].parts[1];
  const makeRows = (prefix: string) => Array.from({ length: 12 }, (_, index) => ({
    ...section.rows[0], key: prefix + index, name: prefix + index,
  }));
  render(<StatisticsPartCard label="合成" sections={[{
    ...section, rows: makeRows("合成パーツ"), "sub-rows": makeRows("合成内訳"),
  }]} />);
  const main = screen.getByRole("button", { name: "残り2件を表示" });
  const detail = screen.getByRole("button", { name: "プラロックチップ内訳の残り2件を表示" });
  for (const [button, other, label] of [
    [main, detail, "上位10件に戻す"],
    [detail, main, "内訳を上位10件に戻す"],
  ] as const) {
    button.focus();
    fireEvent.click(button);
    const collapse = screen.getByRole("button", { name: label });
    expect(collapse).toHaveFocus();
    expect(collapse).toHaveAttribute("aria-expanded", "true");
    expect(other).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(collapse);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute("aria-expanded", "false");
  }
});

it("ラチェットとビットの公開統計カードは従来の見出しを表示する", () => {
  const tournament = statistics.tournaments[0];
  const sample = tournament.parts[0];
  const data: PublicStatisticsData = {
    ...statistics,
    tournaments: [{
      ...tournament,
      parts: [
        { ...sample, key: "ratchet", label: "合成ラチェット欄" },
        { ...sample, key: "bit", label: "合成ビット欄" },
      ],
    }],
  };
  render(<StatisticsView statistics={data} viewer={null} />);
  expect(screen.getByRole("heading", { level: 3, name: "ラチェット" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 3, name: "ビット" })).toBeInTheDocument();
});
