import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TournamentsView } from "../TournamentsView";

describe("TournamentsView", () => {
  it("人数入力中は落ちず、成立する6試合以下を初期値にしてボタン押下後だけ総当たり表を作る", () => {
    render(
      <TournamentsView
        players={[]}
        ratingStates={{}}
        tournaments={[]}
        isBusy={false}
        onCreate={vi.fn(async () => {})}
        onOpen={vi.fn()}
        onDelete={vi.fn(async () => {})}
        onUpdate={vi.fn(async () => {})}
      />,
    );

    const participantCountInput = screen.getByLabelText("参加予定人数");

    // 10人などを入力するとき途中で「1」になる瞬間があってもスケジュール生成を走らせません。
    fireEvent.change(participantCountInput, { target: { value: "1" } });
    expect(screen.getByRole("button", { name: "総当たり表を作成" })).toBeDisabled();

    fireEvent.change(participantCountInput, { target: { value: "8" } });
    const eightPlayerMatchCount = screen.getByLabelText("8人リーグ：1人あたり予選試合数") as HTMLSelectElement;
    expect(eightPlayerMatchCount.value).toBe("6");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "総当たり表を作成" }));
    expect(screen.getByRole("table")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("予選リーグ数"), { target: { value: "2" } });
    const fourPlayerMatchCount = screen.getByLabelText("4人リーグ：1人あたり予選試合数") as HTMLSelectElement;
    expect(fourPlayerMatchCount.value).toBe("3");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
