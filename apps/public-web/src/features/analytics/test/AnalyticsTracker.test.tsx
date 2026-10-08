import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const analyticsMocks = vi.hoisted(() => ({
  trackPageView: vi.fn(),
  trackStatisticsScope: vi.fn(),
}));

vi.mock("../../../lib/analytics", () => analyticsMocks);

import { AnalyticsTracker } from "../AnalyticsTracker";

describe("AnalyticsTracker", () => {
  beforeEach(() => {
    analyticsMocks.trackPageView.mockClear();
    analyticsMocks.trackStatisticsScope.mockClear();
    window.history.replaceState(null, "", "/");
  });

  it("初期表示とハッシュ遷移をページビューとして記録する", () => {
    render(<AnalyticsTracker />);

    expect(analyticsMocks.trackPageView).toHaveBeenCalledWith("home", expect.any(String));

    window.location.hash = "statistics";
    window.dispatchEvent(new HashChangeEvent("hashchange"));

    expect(analyticsMocks.trackPageView).toHaveBeenCalledWith("statistics", expect.any(String));
  });

  it("統計の大会別・月別・累計切替だけをイベント記録する", () => {
    render(
      <>
        <AnalyticsTracker />
        <div className="statistics-scope-tabs">
          <button type="button">大会別</button>
          <button type="button">月別</button>
          <button type="button">累計</button>
        </div>
      </>,
    );

    fireEvent.click(screen.getByRole("button", { name: "月別" }));
    expect(analyticsMocks.trackStatisticsScope).toHaveBeenCalledWith("month");

    fireEvent.click(screen.getByRole("button", { name: "累計" }));
    expect(analyticsMocks.trackStatisticsScope).toHaveBeenCalledWith("cumulative");
  });
});
