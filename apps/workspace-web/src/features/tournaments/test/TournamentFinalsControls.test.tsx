import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TournamentFinalsControls } from "../TournamentFinalsControls";

afterEach(cleanup);

describe("大会の決勝設定", () => {
  it("作成と編集で同じ上限を使い、変更したリーグと人数を通知する", () => {
    const onModeChange = vi.fn();
    const onAdvancingChange = vi.fn();
    render(<TournamentFinalsControls leagueCount={2} finalsMode="standard" finalsCounts={{ A: 1 }}
      leagueCapacities={[3, 2]} defaultFinalsCounts={{ A: 2, B: 1 }}
      isEditing onModeChange={onModeChange} onAdvancingChange={onAdvancingChange} />);
    const groupA = screen.getByRole("combobox", { name: "Aリーグ：決勝進出数（修正）" }) as HTMLSelectElement;
    const groupB = screen.getByRole("combobox", { name: "Bリーグ：決勝進出数（修正）" }) as HTMLSelectElement;
    expect(groupA.value).toBe("1");
    expect(groupB.value).toBe("1");
    expect(within(groupB).getAllByRole("option")).toHaveLength(3);
    fireEvent.change(groupA, { target: { value: "3" } });
    expect(onAdvancingChange).toHaveBeenCalledWith("A", 3);
    fireEvent.change(screen.getByRole("combobox", { name: "決勝トーナメント方式" }), { target: { value: "balanced" } });
    expect(onModeChange).toHaveBeenCalledWith("balanced");
  });

  it("1リーグでは決勝方式を通常配置に固定する", () => {
    render(<TournamentFinalsControls leagueCount={1} finalsMode="balanced" finalsCounts={{}}
      leagueCapacities={[4]} defaultFinalsCounts={{ A: 2 }}
      onModeChange={vi.fn()} onAdvancingChange={vi.fn()} />);
    const mode = screen.getByRole("combobox", { name: "決勝トーナメント方式" }) as HTMLSelectElement;
    expect(mode.disabled).toBe(true);
    expect(mode.value).toBe("standard");
  });
});
