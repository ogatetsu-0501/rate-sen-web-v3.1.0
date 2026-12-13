import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TournamentPreliminaryControls } from "../TournamentPreliminaryControls";

afterEach(cleanup);

describe("大会の予選設定", () => {
  it("自動設定の作成画面では、リーグ数と各試合数の入力を無効にする", () => {
    render(<TournamentPreliminaryControls leagueCount={1} availableLeagueCounts={[1, 2]} leagueSizes={[4]}
      matchCountsByLeagueSize={{}} matchCount={3} />);
    const leagueCount = screen.getByRole("combobox", { name: "予選リーグ数" }) as HTMLSelectElement;
    const matchCount = screen.getByRole("combobox", { name: "4人リーグ：1人あたり予選試合数" }) as HTMLSelectElement;
    expect(leagueCount.disabled).toBe(true);
    expect(matchCount.disabled).toBe(true);
  });

  it("編集画面では選べるリーグ数だけを有効にして変更を通知する", () => {
    const changeLeague = vi.fn();
    const changeMatchCount = vi.fn();
    render(<TournamentPreliminaryControls leagueCount={1} availableLeagueCounts={[1, 2]} leagueSizes={[4]}
      matchCountsByLeagueSize={{}} matchCount={3} onLeagueCountChange={changeLeague} onMatchCountChange={changeMatchCount} />);
    const leagueCount = screen.getByRole("combobox", { name: "予選リーグ数" }) as HTMLSelectElement;
    const unavailable = within(leagueCount).getByRole("option", { name: "3リーグ" }) as HTMLOptionElement;
    expect(unavailable.disabled).toBe(true);
    fireEvent.change(leagueCount, { target: { value: "2" } });
    expect(changeLeague).toHaveBeenCalledWith(2);
    const matchCount = screen.getByRole("combobox", { name: "4人リーグ：1人あたり予選試合数" });
    expect(matchCount).toBeEnabled();
    const option = within(matchCount).getAllByRole("option").at(-1) as HTMLOptionElement;
    fireEvent.change(matchCount, { target: { value: option.value } });
    expect(changeMatchCount).toHaveBeenCalledWith(expect.any(String), Number(option.value));
  });
});
