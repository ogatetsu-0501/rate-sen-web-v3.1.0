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
    isAdmin: false,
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
