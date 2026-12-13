import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TournamentIdentityFields } from "../TournamentIdentityFields";
import { TournamentFinalsControls } from "../TournamentFinalsControls";
import { TournamentPreliminaryControls } from "../TournamentPreliminaryControls";

it("大会形式は表示中の選択肢だけをフォームに渡す", () => {
  const change = vi.fn();
  render(<TournamentIdentityFields name="合成大会" heldOn="2026-12-01" format="league-and-tournament"
    onNameChange={vi.fn()} onHeldOnChange={vi.fn()} onFormatChange={change} />);
  const select = screen.getByRole("combobox", { name: "大会形式" });
  fireEvent.change(select, { target: { value: "league-only" } });
  fireEvent.change(select, { target: { value: "存在しない大会形式" } });
  expect(change.mock.calls).toEqual([["league-only"]]);
});

it("決勝方式と進出人数が空のとき、方式や人数の変更として扱わない", () => {
  const change = vi.fn(), advance = vi.fn();
  render(<TournamentFinalsControls leagueCount={2} finalsMode="standard" finalsCounts={{}}
    leagueCapacities={[5, 4]} defaultFinalsCounts={{ A: 2, B: 2 }}
    onModeChange={change} onAdvancingChange={advance} />);
  const mode = screen.getByRole("combobox", { name: "決勝トーナメント方式" });
  const count = screen.getByRole("combobox", { name: "Aリーグ：決勝進出数" });
  fireEvent.change(mode, { target: { value: "balanced" } });
  fireEvent.change(count, { target: { value: "0" } });
  fireEvent.change(mode, { target: { value: "存在しない決勝方式" } });
  fireEvent.change(count, { target: { value: "空の進出数" } });
  expect(change.mock.calls).toEqual([["balanced"]]);
  expect(advance.mock.calls).toEqual([["A", 0]]);
});

it("予選の選択値は、選べるリーグ数とその人数で使える試合数に限る", () => {
  const change = vi.fn(), matches = vi.fn();
  render(<TournamentPreliminaryControls leagueCount={1} availableLeagueCounts={[1, 2]} leagueSizes={[4]}
    matchCount={3} matchCountsByLeagueSize={{}} onLeagueCountChange={change} onMatchCountChange={matches} />);
  const leagues = screen.getByRole("combobox", { name: "予選リーグ数" });
  const count = screen.getByRole("combobox", { name: "4人リーグ：1人あたり予選試合数" });
  fireEvent.change(leagues, { target: { value: "2" } });
  fireEvent.change(count, { target: { value: "3" } });
  fireEvent.change(leagues, { target: { value: "3" } });
  fireEvent.change(leagues, { target: { value: "範囲外" } });
  fireEvent.change(count, { target: { value: "範囲外" } });
  expect(change.mock.calls).toEqual([[2]]);
  expect(matches.mock.calls).toEqual([["size-4", 3]]);
});
