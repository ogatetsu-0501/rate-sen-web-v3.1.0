import { fireEvent, render, screen, within } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import { AuthenticatedStatisticsDashboard } from "../components/AuthenticatedStatisticsDashboard";
import { useAuthenticatedStatisticsData } from "../useAuthenticatedStatisticsData";
import * as comparison from "../authenticatedStatistics";
import { parts, tournament } from "./fixtures/authenticatedStatistics";

vi.mock("../useAuthenticatedStatisticsData", () => ({ useAuthenticatedStatisticsData: vi.fn() }));
vi.mock("../components/ChartJsCanvas", () => ({ ChartJsCanvas: () => null }));
vi.mock("../components/PersonalAnalyticsDashboard", () => ({ PersonalAnalyticsDashboard: () => null }));

afterEach(() => vi.restoreAllMocks());

it("登録ベイ比較は切替先の選択だけを使い、分析対象が消えても古い選択に戻らない", () => {
  const fixture = structuredClone(tournament);
  fixture.privateData["bey-entries"].p1.push({ parts: ["b2", "r1", "t1"] });
  const catalog = { ...parts, parts: [
    ...parts.parts,
    { "part-id": "b2", name: "Blade B", "type-id": "Bl", "part-name-id": "2", enabled: true },
  ] };
  const mockData = {
    linkedPlayers: [{ "management-id": "p1", "player-name": "合成選手" }],
    selectedPlayerId: "p1",
    setSelectedPlayerId: vi.fn(),
    tournaments: [fixture],
    role: null,
    isLoading: false,
    loadError: "",
  };
  const hook = vi.mocked(useAuthenticatedStatisticsData);
  hook.mockReturnValue(mockData);
  const filter = vi.spyOn(comparison, "filterMatchesByFeature");
  const commits = vi.fn();
  const user = { uid: "fixture-user" } as User;
  const names = new Map([["p1", "合成選手"]]);
  const view = () => (
    <Profiler id="authenticated-statistics" onRender={commits}>
      <AuthenticatedStatisticsDashboard user={user} parts={catalog} ranking={[]}
        tournaments={[fixture.index]} playerNames={names} />
    </Profiler>
  );
  const { rerender } = render(view());
  const featureSelect = screen.getByRole<HTMLSelectElement>("combobox", { name: "対象" });
  expect(within(featureSelect).getAllByRole("option")).toHaveLength(2);
  expect.soft(commits).toHaveBeenCalledTimes(1);
  const second = within(featureSelect).getByRole<HTMLOptionElement>("option", { name: /Blade B/ }).value;
  fireEvent.change(featureSelect, { target: { value: second } });
  expect(featureSelect).toHaveValue(second);
  rerender(view());
  expect(featureSelect).toHaveValue(second);

  filter.mockClear();
  commits.mockClear();
  fireEvent.change(screen.getByRole("combobox", { name: "分析単位" }), { target: { value: "blade" } });
  const selectedBlade = featureSelect.value;
  expect(selectedBlade).not.toBe(second);
  expect(screen.getByRole("heading", { name: "Blade A" })).toBeInTheDocument();
  expect.soft(commits).toHaveBeenCalledTimes(1);
  expect.soft(filter.mock.calls.map(([, , type, key]) => [type, key])).toEqual(
    Array.from({ length: 3 }, () => ["blade", selectedBlade]),
  );

  const unitSelect = screen.getByRole("combobox", { name: "分析単位" });
  fireEvent.change(unitSelect, { target: { value: "存在しない分析単位" } });
  expect(unitSelect).toHaveValue("blade");
  expect(featureSelect).toHaveValue(selectedBlade);

  const secondBlade = within(featureSelect).getByRole<HTMLOptionElement>("option", { name: /Blade B/ }).value;
  fireEvent.change(featureSelect, { target: { value: secondBlade } });
  hook.mockReturnValue({ ...mockData, tournaments: [] });
  rerender(view());
  expect(featureSelect).toHaveValue("");
  expect(screen.getByText("この分析単位で本人の登録データがありません。")).toBeInTheDocument();
  hook.mockReturnValue(mockData);
  rerender(view());
  expect(featureSelect).toHaveValue(selectedBlade);
});

it("個人統計の領域は読込・取得失敗・復旧で同じ見出しを保つ", () => {
  const hook = vi.mocked(useAuthenticatedStatisticsData);
  const user = { uid: "fixture-stat-region" } as User;
  const data = {
    linkedPlayers: [{ "management-id": "p1", "player-name": "合成選手" }],
    selectedPlayerId: "p1", setSelectedPlayerId: vi.fn(), tournaments: [tournament],
    role: null, isLoading: true, loadError: "最初は表示しない合成エラー",
  };
  const view = (revision: number) => (
    <AuthenticatedStatisticsDashboard user={user} parts={parts} ranking={[]} revision={revision}
      tournaments={[tournament.index]} playerNames={new Map([["p1", "合成選手"]])} />
  );
  hook.mockReturnValue(data);
  const { rerender } = render(view(1));
  const region = screen.getByRole("region", { name: "あなたの分析" });
  const heading = within(region).getByRole("heading", { name: "あなたの分析" });
  expect(within(region).getByRole("status")).toHaveTextContent("統計を復号しています");
  expect(within(region).queryByRole("alert")).not.toBeInTheDocument();

  hook.mockReturnValue({ ...data, isLoading: false, loadError: "合成の通信エラー" });
  rerender(view(2));
  expect(screen.getByRole("region", { name: "あなたの分析" })).toBe(region);
  expect(within(region).getByRole("heading", { name: "あなたの分析" })).toBe(heading);
  expect(within(region).getByRole("alert")).toHaveTextContent("合成の通信エラー");
  expect(within(region).queryByRole("status")).not.toBeInTheDocument();

  hook.mockReturnValue({ ...data, isLoading: false, loadError: "" });
  rerender(view(3));
  expect(screen.getByRole("region", { name: "あなたの分析" })).toBe(region);
  expect(within(region).getByRole("heading", { name: "あなたの分析" })).toBe(heading);
  expect(within(region).getByRole("combobox", { name: "ブレーダー" })).toHaveValue("p1");
  expect(within(region).queryByRole("alert")).not.toBeInTheDocument();
});

it.each([
  ["admin", "担当する公開大会の参加選手", "閲覧対象選手の参加大会全体"],
  ["super-admin", "全プレイヤー", "全戦績"],
] as const)("個人向け統計で %s の対象選手と比較範囲を表示する", (role, players, comparisonRange) => {
  const user = { uid: "fixture-role" } as User;
  vi.mocked(useAuthenticatedStatisticsData).mockReturnValue({
    linkedPlayers: [{ "management-id": "p1", "player-name": "合成選手" }],
    selectedPlayerId: "p1", setSelectedPlayerId: vi.fn(), tournaments: [tournament],
    role, isLoading: false, loadError: "",
  });
  render(<AuthenticatedStatisticsDashboard user={user} parts={parts} ranking={[]}
    tournaments={[tournament.index]} playerNames={new Map([["p1", "合成選手"]])} />);
  expect(screen.getByText("管理者閲覧モード：").parentElement).toHaveTextContent(players);
  expect(screen.getByText(/指定した大会開始時レート帯/)).toHaveTextContent(comparisonRange);
  expect(screen.getByRole("combobox", { name: "閲覧するプレイヤー" })).toHaveValue("p1");
});
