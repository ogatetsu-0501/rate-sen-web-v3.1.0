import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { FormEvent } from "react";
import type { PlayerRecord } from "@shared/types";
import { TournamentCreateForm } from "../TournamentCreateForm";
import { useTournamentCreateDraft } from "../useTournamentCreateDraft";

afterEach(cleanup);

const players: PlayerRecord[] = ["01", "02"].map((id) => ({
  "management-id": id, "player-name": "選手" + id, "is-anonymous": false,
  "login-id": "", "firebase-uid": "", "is-active": true, "is-rating-participant": true,
  "is-login-enabled": true, "created-at": "", "updated-at": "",
}));

it("作成フォームは参加者が揃うまで作成できず、入力を親へ返す", () => {
  const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => { event.preventDefault(); });
  const setError = vi.fn();
  function Harness({ isBusy = false }: { isBusy?: boolean }) {
    const draft = useTournamentCreateDraft({ tournaments: [], ratingStates: {}, setError });
    return <TournamentCreateForm draft={draft} players={players} activePlayers={players}
      error="" isBusy={isBusy} onSubmit={onSubmit} />;
  }
  const { rerender } = render(<Harness />);
  expect(screen.getByRole("button", { name: "配置を確定して大会を作成" })).toBeDisabled();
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
