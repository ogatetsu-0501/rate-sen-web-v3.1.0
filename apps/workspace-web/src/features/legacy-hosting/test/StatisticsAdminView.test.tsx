import { act, fireEvent, render, screen } from "@testing-library/react";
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

  it("表示件数を1〜100へ補正し、未入力では既定の10へ戻す", () => {
    const onGenerate = vi.fn();
    render(<StatisticsAdminView draft={null} currentSourceKey="source" isBusy={false} onGenerate={onGenerate} />);
    const tournament = screen.getByLabelText("大会別 カスタム表示件数");
    const month = screen.getByLabelText("月別 カスタム表示件数");
    const cumulative = screen.getByLabelText("累計 カスタム表示件数");
    for (const field of [tournament, month, cumulative]) {
      expect(field).toHaveAttribute("min", "1");
      expect(field).toHaveAttribute("max", "100");
    }
    fireEvent.change(tournament, { target: { value: "0" } });
    fireEvent.change(month, { target: { value: "101" } });
    fireEvent.change(cumulative, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "統計データを生成" }));
    expect(onGenerate).toHaveBeenCalledExactlyOnceWith({ tournament: 1, month: 100, cumulative: 10 });
  });

  it("集計中の再生成を受け付けず、計算元が変わった下書きは再生成が必要と表示する", () => {
    const onGenerate = vi.fn();
    const draft = {
      "source-key": "fixture-old",
      data: {
        version: 1 as const,
        "generated-at": "2026-12-08T00:00:00Z",
        settings: { tournament: 6, month: 12, cumulative: 18 },
        tournaments: [],
        months: [],
        cumulative: null,
      },
    };
    const view = (currentSourceKey: string, isBusy: boolean) => (
      <StatisticsAdminView draft={draft} currentSourceKey={currentSourceKey} isBusy={isBusy} onGenerate={onGenerate} />
    );
    const { rerender } = render(view("fixture-old", false));
    expect(screen.getByText("生成済み")).toBeInTheDocument();
    expect(screen.getByLabelText("大会別 カスタム表示件数")).toHaveValue(6);

    rerender(view("fixture-new", true));
    const generate = screen.getByRole("button", { name: "統計データを生成" });
    expect(screen.getByText("再生成が必要")).toBeInTheDocument();
    expect(screen.getByText("2026-12-08T00:00:00Z")).toBeInTheDocument();
    expect(generate).toBeDisabled();
    fireEvent.click(generate);
    expect(onGenerate).not.toHaveBeenCalled();

    rerender(view("fixture-new", false));
    fireEvent.click(generate);
    expect(onGenerate).toHaveBeenCalledExactlyOnceWith(draft.data.settings);
  });
});

it("端末集計の開始が拒否されたら失敗を表示し、設定を保持して手動で再試行できる", async () => {
  const onGenerate = vi.fn<() => Promise<void>>()
    .mockImplementationOnce(async () => { throw new Error("合成の開始拒否"); })
    .mockResolvedValueOnce(undefined);
  render(<StatisticsAdminView draft={null} currentSourceKey="source" isBusy={false} onGenerate={onGenerate} />);
  const count = screen.getByLabelText("大会別 カスタム表示件数");
  const generate = screen.getByRole("button", { name: "統計データを生成" });
  fireEvent.change(count, { target: { value: "7" } });
  fireEvent.click(generate);
  expect(await screen.findByRole("alert")).toHaveTextContent("合成の開始拒否");
  expect(count).toHaveValue(7);
  expect(onGenerate).toHaveBeenCalledExactlyOnceWith({ tournament: 7, month: 10, cumulative: 10 });

  await act(async () => fireEvent.click(generate));
  expect(onGenerate).toHaveBeenCalledTimes(2);
  expect(onGenerate).toHaveBeenLastCalledWith({ tournament: 7, month: 10, cumulative: 10 });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
