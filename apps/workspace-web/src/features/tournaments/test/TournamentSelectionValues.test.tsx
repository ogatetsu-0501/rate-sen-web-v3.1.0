import { renderToStaticMarkup } from "react-dom/server";
import { TournamentSelect } from "../TournamentSelect";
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

it("大会選択の表示順・選択値・ラベルを保ち、未選択欄だけを必要な画面に出す", () => {
  const actions = vi.fn();
  const options = [{ id: "fixture-z", label: "合成大会Z" }, { id: "fixture-a", label: "合成大会A" }];
  const { rerender } = render(<label className="wide-select"><span>大会</span>
    <TournamentSelect value="" options={options} onChange={actions} includePlaceholder />
  </label>);
  expect(screen.getByRole("combobox", { name: "大会" })).toHaveValue("");
  expect(screen.getAllByRole("option").map(option => option.textContent))
    .toEqual(["選択してください", "合成大会Z", "合成大会A"]);
  fireEvent.change(screen.getByRole("combobox", { name: "大会" }), { target: { value: "fixture-a" } });
  expect(actions).toHaveBeenCalledExactlyOnceWith("fixture-a");
  rerender(<TournamentSelect ariaLabel="修正する大会" value="fixture-z" options={options} onChange={actions} />);
  expect(screen.getByRole("combobox", { name: "修正する大会" })).toHaveValue("fixture-z");
  expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual(["合成大会Z", "合成大会A"]);
});

it.each([false, true])("大会の選択欄は既存の直接描画と同じHTMLになる (未選択欄 %s)", includePlaceholder => {
  const options = [{ id: "fixture-one", label: "合成大会1" }, { id: "fixture-two", label: "合成大会2" }];
  const value = includePlaceholder ? "" : "fixture-two";
  const ariaLabel = includePlaceholder ? undefined : "修正する大会";
  const onChange = vi.fn();
  const original = <select aria-label={ariaLabel} value={value} onChange={onChange}>
    {includePlaceholder && <option value="">選択してください</option>}
    {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
  </select>;
  expect(renderToStaticMarkup(<TournamentSelect value={value} options={options} onChange={onChange}
    ariaLabel={ariaLabel} includePlaceholder={includePlaceholder} />)).toBe(renderToStaticMarkup(original));
});
