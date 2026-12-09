import { render, screen, waitFor } from "@testing-library/react";
import type { ChartConfiguration } from "chart.js";
import { afterEach, expect, it, vi } from "vitest";
import { ChartJsCanvas } from "../components/ChartJsCanvas";

const chart = vi.hoisted(() => ({ draw: vi.fn(), destroy: vi.fn() }));

vi.mock("chart.js/auto", () => ({
  default: class {
    static defaults = {};
    destroy = chart.destroy;
    constructor(context: CanvasRenderingContext2D, config: ChartConfiguration) {
      chart.draw(context, config);
    }
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("統計グラフに読み上げ名を付け、画面を離れたらグラフを破棄する", async () => {
  const context = {} as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context);
  const config: ChartConfiguration<"bar"> = {
    type: "bar",
    data: { labels: ["合成データ"], datasets: [{ data: [4] }] },
  };
  const { unmount } = render(<ChartJsCanvas ariaLabel="採用率上位パーツ" config={config} />);
  expect(screen.getByRole("img", { name: "採用率上位パーツ" })).toBeInTheDocument();
  await waitFor(() => expect(chart.draw).toHaveBeenCalledExactlyOnceWith(context, config));
  unmount();
  expect(chart.destroy).toHaveBeenCalledTimes(1);
});
