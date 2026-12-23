import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { FormEvent } from "react";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { TournamentsView } from "../TournamentsView";
import { TournamentCreateForm } from "../TournamentCreateForm";
import { useTournamentCreateDraft } from "../useTournamentCreateDraft";
import { tournamentPlayer } from "./fixtures/tournamentPlayer";

afterEach(cleanup);

const players = ["01", "02"].map((id) => tournamentPlayer(id, "選手" + id, true));

it("作成フォームは参加者が揃うまで作成できず、入力を親へ返す", () => {
  const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => { event.preventDefault(); });
  const setError = vi.fn();
  function Harness({ isBusy = false }: { isBusy?: boolean }) {
    const { formDraft: draft } = useTournamentCreateDraft({ tournaments: [], ratingStates: {}, setError });
    return <TournamentCreateForm draft={draft}
      players={[...players, { ...tournamentPlayer("03", "休止選手"), "is-active": false }]}
      error="" isBusy={isBusy} onSubmit={onSubmit} />;
  }
  const { rerender } = render(<Harness />);
  expect(screen.getByRole("button", { name: "配置を確定して大会を作成" })).toBeDisabled();
  expect(screen.queryByRole("checkbox", { name: /休止選手/ })).not.toBeInTheDocument();
  rerender(<Harness isBusy />);
  expect(screen.getByRole("button", { name: "作成中…" })).toBeDisabled();
  rerender(<Harness />);
  fireEvent.change(screen.getByRole("combobox", { name: "大会形式" }), { target: { value: "tournament-only" } });
  const submit = screen.getByRole("button", { name: "シードを確定して大会を作成" }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: /選手01/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /選手02/ }));
  expect(submit.disabled).toBe(false);
  fireEvent.click(submit);
  expect(onSubmit).toHaveBeenCalledOnce();
});

it.each([
  { count: 1, limit: 32, preliminary: true, validMatchCounts: true, busy: false, disabled: true },
  { count: 2, limit: 32, preliminary: true, validMatchCounts: true, busy: false, disabled: false },
  { count: 32, limit: 32, preliminary: true, validMatchCounts: true, busy: false, disabled: false },
  { count: 33, limit: 32, preliminary: true, validMatchCounts: true, busy: false, disabled: true },
  { count: 2, limit: 32, preliminary: true, validMatchCounts: false, busy: false, disabled: true },
  { count: 2, limit: 32, preliminary: false, validMatchCounts: false, busy: false, disabled: false },
  { count: 2, limit: 32, preliminary: true, validMatchCounts: true, busy: true, disabled: true },
])("参加$count人・上限$limit・予選$preliminary・予選試合数有効$validMatchCounts・処理中$busyの作成可否を維持", (
  { count, limit, preliminary, validMatchCounts, busy, disabled },
) => {
  function Harness() {
    const { formDraft: draft } = useTournamentCreateDraft({ tournaments: [], ratingStates: {}, setError: vi.fn() });
    return <TournamentCreateForm
      draft={{ ...draft, participantCount: count, participantSelectionLimit: limit,
        hasPreliminary: preliminary, hasValidMatchCounts: validMatchCounts }}
      players={players} error="" isBusy={busy} onSubmit={vi.fn()}
    />;
  }
  render(<Harness />);
  const button = screen.getByRole("button", { name: /大会を作成|作成中/ });
  if (disabled) expect(button).toBeDisabled();
  else expect(button).toBeEnabled();
});

it("大会情報の入力では選手行を作り直さず、最新の参加順・上限・作成データを保つ", async () => {
  const readName = vi.fn();
  const roster = Array.from({ length: 200 }, (_, n) => {
    const id = `p${String(n + 1).padStart(3, "0")}`;
    const player = tournamentPlayer(id, id, true);
    Object.defineProperty(player, "player-name", {
      get: () => { readName(id); return `選手${id}`; }, enumerable: true,
    });
    return player;
  });
  const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
  const props = {
    mode: "create" as const, ratingStates: {}, tournaments: [], isBusy: false,
    onCreate, onOpen: vi.fn(), onDelete: vi.fn(async () => {}), onUpdate: vi.fn(async () => {}),
  };
  const { rerender } = render(<TournamentsView {...props} players={roster} />);
  fireEvent.change(screen.getByRole("combobox", { name: "大会形式" }), { target: { value: "tournament-only" } });
  const group = screen.getByRole("group", { name: /^参加者/ });
  const checkboxes = () => Array.from(group.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  const slots = checkboxes();
  expect(slots).toHaveLength(200);
  expect(slots[0]).toHaveAccessibleName(/選手p001/);
  expect(slots[199]).toHaveAccessibleName(/選手p200/);
  for (const slot of slots.slice(0, 32)) fireEvent.click(slot);
  expect(slots[31]).toBeChecked();
  expect(slots[32]).toBeDisabled();
  readName.mockClear();
  for (const name of ["試", "試合", "試合用大会"]) {
    fireEvent.change(screen.getByLabelText("大会名"), { target: { value: name } });
  }
  fireEvent.change(screen.getByLabelText("開催日"), { target: { value: "2026-12-23" } });
  fireEvent.click(screen.getByLabelText("ベイのデータを収集する（採用3ベイ登録・パーツ統計）"));
  const unrelatedRowEvaluations = readName.mock.calls.length;
  const updatedSlots = checkboxes();
  expect(updatedSlots).toHaveLength(slots.length);
  expect(updatedSlots.every((slot, i) => slot === slots[i])).toBe(true);
  fireEvent.click(slots[0]);
  expect(slots[32]).toBeEnabled();
  fireEvent.click(slots[32]);
  expect(slots[0]).toBeDisabled();
  fireEvent.click(slots[32]);
  fireEvent.click(slots[0]);
  expect(slots[0]).toBeChecked();
  const hidden = { ...roster[199], "is-active": false };
  rerender(<TournamentsView {...props} players={[...roster.slice(0, 199), hidden]} />);
  expect(checkboxes()).toHaveLength(199);
  expect(slots[199]).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "シードを確定して大会を作成" }));
  await waitFor(() => expect(onCreate).toHaveBeenCalledOnce());
  const expectedIds = [...roster.slice(1, 32), roster[0]].map(player => player["management-id"]);
  expect(onCreate.mock.calls[0][0]).toMatchObject({
    tournament: {
      "tournament-name": "試合用大会", "held-on": "2026-12-23", "collect-bey-data": false,
      "participant-ids": expectedIds, "tournament-format": "tournament-only",
    },
    matches: [],
  });
  expect(unrelatedRowEvaluations).toBe(0);
});

it("レート優先モードを実際の作成フォームから選び、段階シードを大会データとして保存する", async () => {
  const ids = Array.from({ length: 21 }, (_, i) => `p${i + 1}`);
  const ratingStates = Object.fromEntries(ids.map((id, i) => [
    id, { rating: [1800, 1750, 1700, 1650, 1600, 1575, 1550, 1525][i] ?? 1450, deviation: 50, volatility: 0.06 },
  ]));
  const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
  const roster = ids.map(id => tournamentPlayer(id, id, true));
  render(<TournamentsView mode="create" ratingStates={ratingStates} tournaments={[]} isBusy={false}
    players={roster} onCreate={onCreate} onOpen={vi.fn()} onDelete={vi.fn(async () => {})} onUpdate={vi.fn(async () => {})} />);
  fireEvent.change(screen.getByRole("combobox", { name: "大会形式" }), { target: { value: "tournament-only" } });
  fireEvent.change(screen.getByRole("combobox", { name: "トーナメントの組み分け" }), { target: { value: "rating-priority" } });
  fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "段階シード大会" } });
  for (const box of screen.getByRole("group", { name: /^参加者/ }).querySelectorAll('input[type="checkbox"]')) fireEvent.click(box);
  fireEvent.click(screen.getByRole("button", { name: "シードを確定して大会を作成" }));
  await waitFor(() => expect(onCreate).toHaveBeenCalledOnce());
  const tournament = onCreate.mock.calls[0][0].tournament;
  expect(tournament["tournament-format"]).toBe("tournament-only");
  const slots = tournament["tournament-seed-slots"]!;
  expect(slots).toHaveLength(32);
  expect(slots.filter(id => id === null)).toHaveLength(11);
  expect(new Set(slots.filter(Boolean))).toEqual(new Set(ids));
  for (const id of ids.slice(0, 3)) {
    const start = Math.floor(slots.indexOf(id) / 4) * 4;
    expect(slots.slice(start, start + 4).filter(Boolean)).toEqual([id]);
  }
  expect(screen.getByRole("combobox", { name: "大会形式" })).toHaveValue("league-and-tournament");
});
