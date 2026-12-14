import { act, fireEvent, render, screen } from "@testing-library/react";
import type { User } from "firebase/auth";
import { afterEach, expect, it, vi } from "vitest";
import type { PublicStatisticsData, PublicStatisticsPeriod } from "@shared/types";
import type { PublicDataBundle } from "../../lib/publicData";
import App from "../../App";

const fixture = vi.hoisted(() => ({
  chartRender: vi.fn(), viewerRender: vi.fn(), observe: vi.fn(), pageData: vi.fn(), loadPublicData: vi.fn(),
}));

vi.mock("../../lib/firebase/auth", () => ({ observePublicUser: fixture.observe }));
vi.mock("../usePublicPageData", () => ({ usePublicPageData: fixture.pageData }));
vi.mock("../../features/statistics/components/ChartJsCanvas", () => ({
  ChartJsCanvas: ({ ariaLabel }: { ariaLabel: string }) => {
    fixture.chartRender();
    return <canvas role="img" aria-label={ariaLabel} />;
  },
}));
vi.mock("../../features/statistics/components/AuthenticatedStatisticsDashboard", () => ({
  AuthenticatedStatisticsDashboard: ({ user, revision }: { user: User; revision: number }) => {
    fixture.viewerRender();
    return <p>{`合成ログイン ${user.uid} / 公開版 ${revision}`}</p>;
  },
}));

const total: PublicStatisticsPeriod = {
  "scope-type": "cumulative", "scope-key": "total", label: "合成累計",
  "participant-entry-count": 2, "registered-entry-count": 2, "registered-bey-count": 6,
  "coverage-rate": 100, "match-count": 1, customs: [],
  parts: [{
    key: "blade", label: "ブレード", "sort-order": 1, "denominator-label": "全登録枠",
    rows: [{ key: "fixture-part", name: "合成ブレード", "adoption-count": 1, "adoption-denominator": 2,
      "adoption-rate": 50, wins: 1, losses: 0, "match-count": 1, "win-rate": 100 }],
  }],
};

const statistics: PublicStatisticsData = {
  version: 1, "generated-at": "2026-01-01T00:00:00Z", settings: { tournament: 5, month: 5, cumulative: 5 },
  tournaments: [], months: [{ ...total, "scope-type": "month", "scope-key": "2026-01", label: "合成月別" }],
  cumulative: total,
};
const publicData: PublicDataBundle = {
  players: { version: 1, "generated-at": "", players: [] },
  ranking: [], "rating-state": { version: 1, "last-tournament-id": "", "updated-at": "", players: {} },
  parts: { version: 1, "updated-at": "", categories: [], parts: [] },
  tournaments: { version: 1, "generated-at": "", "publish-revision": 2, tournaments: [] },
  notices: { version: 1, "generated-at": "", notices: [] }, statistics,
};

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.clearAllMocks();
});

it("メニューの開閉では統計を再描画せず、集計期間と公開版・認証の変更は反映する", async () => {
  window.history.replaceState(null, "", "/#statistics");
  const user = (uid: string) => ({ uid }) as User;
  let onAuthChange = (_user: User | null) => {};
  fixture.observe.mockImplementation((listener: typeof onAuthChange) => {
    onAuthChange = listener;
    listener(user("A"));
    return () => undefined;
  });
  function setPageData(value: PublicDataBundle) {
    fixture.pageData.mockReturnValue({ publicData: value, hasPublicData: true, isLoadingData: false,
      isRefreshing: false, dataError: "", updatePublicData: fixture.loadPublicData });
  }
  setPageData(publicData);
  const { rerender } = render(<App />);
  expect(await screen.findByText("合成ログイン A / 公開版 2")).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "採用率上位パーツ" })).toBeInTheDocument();
  // 初回描画後の期間キー同期を測定対象に含めない。
  await act(async () => {});
  const measured = () => [fixture.chartRender.mock.calls.length, fixture.viewerRender.mock.calls.length];
  const before = measured();
  fireEvent.click(screen.getByRole("button", { name: "メニューを開く" }));
  fireEvent.click(screen.getByRole("button", { name: "メニューを閉じる" }));
  expect(measured().map((count, index) => count - before[index])).toEqual([0, 0]);
  expect(fixture.loadPublicData).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "累計" }));
  expect(screen.getByText("合成累計")).toBeInTheDocument();
  expect(fixture.chartRender.mock.calls.length).toBeGreaterThan(before[0]);

  setPageData({
    ...publicData, tournaments: { ...publicData.tournaments, "publish-revision": 3 },
    statistics: { ...statistics, cumulative: { ...total, label: "合成累計・更新後" } },
  });
  rerender(<App />);
  expect(screen.getByText("合成累計・更新後")).toBeInTheDocument();
  expect(screen.getByText("合成ログイン A / 公開版 3")).toBeInTheDocument();
  act(() => onAuthChange(user("B")));
  expect(screen.getByText("合成ログイン B / 公開版 3")).toBeInTheDocument();
  act(() => onAuthChange(null));
  expect(screen.queryByText("合成ログイン B / 公開版 3")).not.toBeInTheDocument();
});
