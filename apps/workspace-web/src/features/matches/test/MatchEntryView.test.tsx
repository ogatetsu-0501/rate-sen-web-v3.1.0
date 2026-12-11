import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PRELIMINARY_ROUND } from "@shared/constants";
import type { MatchRecord, PlayerRecord, TournamentRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { MatchEntryView } from "../MatchEntryView";

const players: PlayerRecord[] = [
  {
    "management-id": "player-a",
    "player-name": "アルファ",
    "is-anonymous": false,
    "login-id": "",
    "firebase-uid": "",
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": false,
    "created-at": "",
    "updated-at": "",
  },
  {
    "management-id": "player-b",
    "player-name": "ベータ",
    "is-anonymous": false,
    "login-id": "",
    "firebase-uid": "",
    "is-active": true,
    "is-rating-participant": true,
    "is-login-enabled": false,
    "created-at": "",
    "updated-at": "",
  },
];

function tournamentRecord(): TournamentRecord {
  return {
    "tournament-id": "tournament-1",
    "tournament-name": "テスト大会",
    "held-on": "2026-10-08",
    "participant-ids": ["player-a", "player-b"],
    "preliminary-league-count": 1,
    "preliminary-match-count": 1,
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: ["player-a", "player-b"] },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": "",
    "updated-at": "",
    revision: 1,
  };
}

function pendingMatch(): MatchRecord {
  return {
    "match-id": "match-1",
    "player-1-management-id": "player-a",
    "player-2-management-id": "player-b",
    "player-1-score": null,
    "player-2-score": null,
    "round-name": PRELIMINARY_ROUND,
    "group-name": "A",
    "is-forfeit": false,
    "match-order": 1,
    status: "pending",
    "created-at": "",
    "updated-at": "",
  };
}

describe("MatchEntryView", () => {
  it("予選と全試合の入力済み件数を分け、不戦試合も完了として数える", () => {
    const pending = pendingMatch();
    const bundle: TournamentBundle = {
      tournament: tournamentRecord(),
      matches: [
        pending,
        { ...pending, "match-id": "preliminary-completed", "match-order": 2,
          status: "completed", "is-forfeit": true, "player-1-score": 4, "player-2-score": 0 },
        { ...pending, "match-id": "semifinal-completed", "round-name": "準決勝", "group-name": "",
          "match-order": 3, status: "completed", "player-1-score": 4, "player-2-score": 1 },
        { ...pending, "match-id": "final-pending", "round-name": "決勝", "group-name": "", "match-order": 4 },
      ],
    };

    render(
      <MatchEntryView
        players={players}
        tournaments={[bundle]}
        selectedTournamentId="tournament-1"
        isBusy={false}
        onSelectTournament={vi.fn()}
        onSaveMatch={vi.fn(async () => {})}
        onFinalizePreliminary={vi.fn(async () => {})}
        onFinalizeTournament={vi.fn(async () => {})}
      />,
    );

    expect(screen.getByText("2/4入力済み")).toBeInTheDocument();
    expect(screen.getByText("1/2試合")).toBeInTheDocument();
  });

  it("最後の試合の保存が反映されたら、先頭の未入力試合へ戻る", async () => {
    const first: MatchRecord = { ...pendingMatch(), "round-name": "準決勝", "group-name": "" };
    const last: MatchRecord = { ...first, "match-id": "match-2", "round-name": "決勝", "match-order": 2 };
    const tournament = tournamentRecord();
    const onSaveMatch = vi.fn(async (_id: string, _updatedMatch: MatchRecord) => {});
    const renderView = (matches: MatchRecord[]) => (
      <MatchEntryView
        players={players}
        tournaments={[{ tournament, matches }]}
        selectedTournamentId="tournament-1"
        isBusy={false}
        onSelectTournament={vi.fn()}
        onSaveMatch={onSaveMatch}
        onFinalizePreliminary={vi.fn(async () => {})}
        onFinalizeTournament={vi.fn(async () => {})}
      />
    );
    const { rerender } = render(renderView([last, first]));
    fireEvent.click(screen.getByRole("button", { name: /^2\s*決勝/ }));
    expect(screen.getByText("入力 2/2")).toBeInTheDocument();
    fireEvent.click(within(screen.getByLabelText("対戦者1のスコア")).getByRole("button", { name: "4" }));
    fireEvent.click(within(screen.getByLabelText("対戦者2のスコア")).getByRole("button", { name: "1" }));
    fireEvent.click(screen.getByRole("button", { name: "結果を保存して次へ" }));
    await waitFor(() => expect(onSaveMatch).toHaveBeenCalledTimes(1));
    rerender(renderView([onSaveMatch.mock.calls[0][1], first]));
    expect(await screen.findByText("入力 1/2")).toBeInTheDocument();
  });

  it.each([false, true])("保存失敗は保存した大会を表示中の場合だけ通知する (大会切替=%s)", async (switchTournament) => {
    const first = { tournament: tournamentRecord(), matches: [pendingMatch()] };
    const second = {
      tournament: { ...tournamentRecord(), "tournament-id": "tournament-2", "tournament-name": "切替先の大会" },
      matches: [{ ...pendingMatch(), "match-id": "match-other" }],
    };
    let rejectSave!: (reason: Error) => void;
    const onSaveMatch = vi.fn(() => new Promise<void>((_resolve, reject) => { rejectSave = reject; }));
    const view = (id: string) => (
      <MatchEntryView players={players} tournaments={[first, second]} selectedTournamentId={id}
        isBusy={false} onSelectTournament={vi.fn()} onSaveMatch={onSaveMatch}
        onFinalizePreliminary={vi.fn(async () => {})} onFinalizeTournament={vi.fn(async () => {})} />
    );
    const { rerender } = render(view("tournament-1"));
    fireEvent.click(within(screen.getByLabelText("対戦者1のスコア")).getByRole("button", { name: "4" }));
    fireEvent.click(within(screen.getByLabelText("対戦者2のスコア")).getByRole("button", { name: "1" }));
    fireEvent.click(screen.getByRole("button", { name: "結果を保存して次へ" }));
    expect(onSaveMatch).toHaveBeenCalledExactlyOnceWith("tournament-1", expect.objectContaining({ "match-id": "match-1" }));

    const visibleTournamentId = switchTournament ? "tournament-2" : "tournament-1";
    rerender(view(visibleTournamentId));
    expect(screen.getByRole("combobox", { name: "大会" })).toHaveValue(visibleTournamentId);
    await act(async () => { rejectSave(new Error("前の大会の保存エラー")); });
    const message = screen.queryByText("前の大会の保存エラー");
    if (switchTournament) expect(message).not.toBeInTheDocument();
    else expect(message).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "結果を保存して次へ" })).toBeEnabled();
  });

  it("ベイ登録が0件でも試合結果を入力できる", async () => {
    const bundle: TournamentBundle = {
      tournament: tournamentRecord(),
      matches: [pendingMatch()],
    };

    render(
      <MatchEntryView
        players={players}
        tournaments={[bundle]}
        selectedTournamentId="tournament-1"
        isBusy={false}
        onSelectTournament={vi.fn()}
        onSaveMatch={vi.fn(async () => {})}
        onFinalizePreliminary={vi.fn(async () => {})}
        onFinalizeTournament={vi.fn(async () => {})}
      />,
    );

    expect(await screen.findByRole("heading", { name: "結果入力" })).toBeInTheDocument();
    expect(await screen.findByLabelText("対戦者1のスコア")).toBeInTheDocument();
    expect(screen.queryByText("結果入力の前に、参加者全員の3ベイを登録してください。")).not.toBeInTheDocument();
  });
});
