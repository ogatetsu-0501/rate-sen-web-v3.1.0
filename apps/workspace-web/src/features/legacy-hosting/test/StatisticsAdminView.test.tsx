import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StatisticsAdminView } from "../StatisticsAdminView";

describe("StatisticsAdminView", () => {
  it("大会・月・累計ごとの表示件数を指定して統計生成できる", () => {
    const onGenerate = vi.fn();
    render(
      <StatisticsAdminView
        draft={null}
        currentSourceKey="source"
        isBusy={false}
        onGenerate={onGenerate}
      />,
    );

    fireEvent.change(screen.getByLabelText("大会別 カスタム表示件数"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("月別 カスタム表示件数"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("累計 カスタム表示件数"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "統計データを生成" }));

    expect(onGenerate).toHaveBeenCalledWith({ tournament: 5, month: 12, cumulative: 30 });
  });
});
