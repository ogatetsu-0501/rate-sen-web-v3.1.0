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

function makeTiedGroup(): TournamentBundle {
  const ids = ["player-a", "player-b", "player-c"];
  return {
    tournament: {
      ...tournamentRecord(), "participant-ids": ids, "preliminary-groups": { A: ids },
      "preliminary-match-count": 2,
    },
    matches: ids.map((id, index) => ({
      ...pendingMatch(), "match-id": "tie-" + index,
      "player-1-management-id": id, "player-2-management-id": ids[(index + 1) % ids.length],
      "player-1-score": 4, "player-2-score": 0, "match-order": index + 1, status: "completed",
    })),
  };
}

it("同率ダイアログの中だけでTab移動し、Escで確定せず元のボタンへ戻る", () => {
  const bundle = makeTiedGroup();
  const finalize = vi.fn(async () => {});
  render(
    <MatchEntryView players={players} tournaments={[bundle]} selectedTournamentId="tournament-1"
      isBusy={false} onSelectTournament={vi.fn()} onSaveMatch={vi.fn()} onFinalizePreliminary={finalize}
      onFinalizeTournament={vi.fn()} />,
  );
  const trigger = screen.getByRole("button", { name: /順位を確認・確定/ });
  trigger.focus();
  fireEvent.click(trigger);
  const modal = screen.getByRole("dialog", { name: "じゃんけん後の順" });
  const title = within(modal).getByRole("heading", { name: "じゃんけん後の順" });
  const first = within(modal).getAllByRole("button", { name: /を下へ/ })[0];
  const last = within(modal).getByRole("button", { name: "この順で確定" });
  expect(title).toHaveFocus();
  fireEvent.keyDown(title, { key: "Tab", shiftKey: true });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: "Tab" });
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(finalize).not.toHaveBeenCalled();
});

it("同率の並べ替え操作が無効になったら同じ選手のもう一方へフォーカスし、表示順で確定する", async () => {
  const bundle = makeTiedGroup();
  const finalize = vi.fn(async (_tournament: TournamentRecord) => {});
  const view = (current: TournamentBundle) => (
    <MatchEntryView players={players} tournaments={[current]} selectedTournamentId="tournament-1"
      isBusy={false} onSelectTournament={vi.fn()} onSaveMatch={vi.fn()} onFinalizePreliminary={finalize}
      onFinalizeTournament={vi.fn()} />
  );
  const { rerender } = render(view(bundle));
  fireEvent.click(screen.getByRole("button", { name: /順位を確認・確定/ }));
  const modal = screen.getByRole("dialog");
  const entry = within(modal).getByRole("button", { name: "player-b｜ベータを上へ" });
  const opposite = within(modal).getByRole("button", { name: "player-b｜ベータを下へ" });
  entry.focus();
  fireEvent.click(entry);
  expect(entry).toBeDisabled();
  expect(opposite).toHaveFocus();
  fireEvent.click(within(modal).getByRole("button", { name: "この順で確定" }));
  await waitFor(() => expect(finalize).toHaveBeenCalledTimes(1));
  expect(finalize.mock.calls[0][0]["group-janken-orders"].A).toEqual(["player-b", "player-a", "player-c"]);
  rerender(view({ ...bundle, tournament: finalize.mock.calls[0][0] }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "結果入力" })).toHaveFocus();
});

it("じゃんけん順位の保存エラーをダイアログ内に表示し、同じ順で再試行できる", async () => {
  const bundle = makeTiedGroup();
  const finalize = vi.fn(async (_tournament: TournamentRecord) => {})
    .mockRejectedValueOnce(new Error("合成の確定エラー"));
  render(
    <MatchEntryView players={players} tournaments={[bundle]} selectedTournamentId="tournament-1"
      isBusy={false} onSelectTournament={vi.fn()} onSaveMatch={vi.fn()} onFinalizePreliminary={finalize}
      onFinalizeTournament={vi.fn()} />,
  );
  fireEvent.click(screen.getByRole("button", { name: /順位を確認・確定/ }));
  const modal = screen.getByRole("dialog", { name: "じゃんけん後の順" });
  const upward = within(modal).getByRole("button", { name: "player-b｜ベータを上へ" });
  fireEvent.click(upward);
  const confirm = within(modal).getByRole("button", { name: "この順で確定" });
  fireEvent.click(confirm);
  expect(await within(modal).findByRole("alert")).toHaveTextContent("合成の確定エラー");
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(finalize).toHaveBeenCalledTimes(1);
  expect(modal).toBeInTheDocument();
  fireEvent.click(confirm);
  await waitFor(() => expect(modal).not.toBeInTheDocument());
  expect(finalize).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(finalize.mock.calls.map(([tournament]) => tournament["group-janken-orders"].A)).toEqual([
    ["player-b", "player-a", "player-c"], ["player-b", "player-a", "player-c"],
  ]);
});
