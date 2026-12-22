import { workspaceMatch } from "@workspace/test/fixtures/workspaceMatch";
import { workspaceTournament } from "@workspace/test/fixtures/workspaceTournament";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as standingsCore from "@core/standings";
import * as bracketCore from "@core/bracket";
import type { ComponentProps } from "react";
import type { MatchRecord, TournamentRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { tournamentPlayer } from "../../tournaments/test/fixtures/tournamentPlayer";
import { tournamentSelectionOptions } from "../../tournaments/tournamentSelectionOptions";
import { MatchEntryView } from "../MatchEntryView";

type MatchEntryFixtureProps = Omit<ComponentProps<typeof MatchEntryView>, "bundle" | "tournamentOptions"> & {
  tournaments: readonly NonNullable<ComponentProps<typeof MatchEntryView>["bundle"]>[];
};

function MatchEntryFixture({ tournaments, ...props }: MatchEntryFixtureProps) {
  const bundle = tournaments.find(({ tournament }) => tournament["tournament-id"] === props.selectedTournamentId) ?? null;
  return <MatchEntryView {...props} bundle={bundle} tournamentOptions={tournamentSelectionOptions(tournaments)} />;
}

const players = [
  tournamentPlayer("player-a", "アルファ"),
  tournamentPlayer("player-b", "ベータ"),
];

function tournamentRecord(): TournamentRecord {
  return workspaceTournament({
    "tournament-id": "tournament-1",
    "tournament-name": "テスト大会",
    "held-on": "2026-10-08",
    "participant-ids": ["player-a", "player-b"],
    "preliminary-groups": { A: ["player-a", "player-b"] },
  });
}

describe("MatchEntryView", () => {
  it("得点の入力だけでは確定順位を再計算せず、選手名と保存済み結果の更新は反映する", () => {
    const tournament = { ...tournamentRecord(), "preliminary-finalized-at": "2026-10-08T10:00:00Z" };
    const preliminary: MatchRecord = { ...workspaceMatch(), status: "completed", "player-1-score": 4, "player-2-score": 0 };
    const final: MatchRecord = { ...workspaceMatch(), "match-id": "final", "round-name": "決勝", "group-name": "", "match-order": 2 };
    const initial = [preliminary, final];
    const changed = [{ ...preliminary, "player-1-score": 0, "player-2-score": 4 }, final];
    const view = (matches: MatchRecord[], currentPlayers = players) => (
      <MatchEntryFixture players={currentPlayers} tournaments={[{ tournament, matches }]}
        selectedTournamentId="tournament-1" isBusy={false} onSelectTournament={vi.fn()} onSaveMatch={vi.fn()}
        onFinalizePreliminary={vi.fn()} onFinalizeTournament={vi.fn()} />
    );
    const calculate = vi.spyOn(standingsCore, "calculateGroupStandings");
    const placements = vi.spyOn(bracketCore, "derivePlacements");
    try {
      const { rerender } = render(view(initial));
      const rows = () => within(screen.getByRole("article")).getAllByRole("listitem");
      expect(rows()[0]).toHaveTextContent("アルファ");
      expect(calculate).toHaveBeenCalledTimes(1);
      calculate.mockClear();
      placements.mockClear();
      const left = within(screen.getByLabelText("対戦者1のスコア"));
      const right = within(screen.getByLabelText("対戦者2のスコア"));
      fireEvent.click(left.getByRole("button", { name: "0" }));
      fireEvent.click(right.getByRole("button", { name: "4" }));
      fireEvent.click(left.getByRole("button", { name: "1" }));
      expect(calculate).not.toHaveBeenCalled();
      expect(placements).not.toHaveBeenCalled();
      expect(rows()[0]).toHaveTextContent("アルファ");
      const renamed = [players[0], tournamentPlayer("player-b", "ベータ改")];
      rerender(view(initial, renamed));
      expect(calculate).not.toHaveBeenCalled();
      expect(placements).not.toHaveBeenCalled();
      expect(rows()[1]).toHaveTextContent("ベータ改");
      rerender(view(changed, renamed));
      expect(calculate).toHaveBeenCalledTimes(1);
      expect(placements).toHaveBeenCalledTimes(1);
      expect(rows()[0]).toHaveTextContent("ベータ改");
    } finally {
      calculate.mockRestore();
      placements.mockRestore();
    }
  });

  it("左右の得点ボタンを区別し、未入力ではなく明示的な0点として保存する", async () => {
    const bundle = { tournament: tournamentRecord(), matches: [workspaceMatch()] };
    const onSaveMatch = vi.fn(async () => {});
    render(<MatchEntryFixture players={players} tournaments={[bundle]} selectedTournamentId="tournament-1"
      isBusy={false} onSelectTournament={vi.fn()} onSaveMatch={onSaveMatch}
      onFinalizePreliminary={vi.fn(async () => {})} onFinalizeTournament={vi.fn(async () => {})} />);
    const left = within(screen.getByLabelText("対戦者1のスコア"));
    const right = within(screen.getByLabelText("対戦者2のスコア"));
    expect(left.getByRole("button", { name: "0" })).not.toHaveClass("score-button--selected");
    fireEvent.click(left.getByRole("button", { name: "0" }));
    fireEvent.click(right.getByRole("button", { name: "4" }));
    expect(left.getByRole("button", { name: "0" })).toHaveClass("score-button--selected");
    expect(right.getByRole("button", { name: "0" })).not.toHaveClass("score-button--selected");
    expect(right.getByRole("button", { name: "4" })).toHaveClass("score-button--selected");
    fireEvent.click(screen.getByRole("button", { name: "結果を保存して次へ" }));
    await waitFor(() => expect(onSaveMatch).toHaveBeenCalledWith("tournament-1", expect.objectContaining({
      "player-1-score": 0, "player-2-score": 4, status: "completed",
    })));
  });

  it("予選と全試合の入力済み件数を分け、不戦試合も完了として数える", () => {
    const pending = workspaceMatch();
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
      <MatchEntryFixture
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

  it.each(["大会名", "別の試合結果"] as const)("%sが更新されても入力中のスコアを保持する", async change => {
    const first = workspaceMatch();
    const second = { ...workspaceMatch(), "match-id": "match-2", "match-order": 2 };
    const bundle: TournamentBundle = { tournament: tournamentRecord(), matches: [first, second] };
    const onSaveMatch = vi.fn(async () => {});
    const view = (entry: TournamentBundle) => (
      <MatchEntryFixture players={players} tournaments={[entry]} selectedTournamentId={entry.tournament["tournament-id"]}
        isBusy={false} onSelectTournament={vi.fn()} onSaveMatch={onSaveMatch}
        onFinalizePreliminary={vi.fn(async () => {})} onFinalizeTournament={vi.fn(async () => {})} />
    );
    const { rerender } = render(view(bundle));
    const score = (player: 1 | 2, value: string) => {
      const label = player === 1 ? "対戦者1のスコア" : "対戦者2のスコア";
      return within(screen.getByLabelText(label)).getByRole("button", { name: value });
    };
    const forfeit = screen.getByRole("checkbox", { name: /不戦試合/ });
    fireEvent.click(score(1, "4"));
    fireEvent.click(score(2, "1"));
    fireEvent.click(forfeit);
    expect(score(1, "4")).toHaveClass("score-button--selected");
    expect(forfeit).toBeChecked();

    const changed = structuredClone(bundle);
    if (change === "大会名") {
      changed.tournament["tournament-name"] = "更新した大会名";
    } else {
      Object.assign(changed.matches[1], { status: "completed", "player-1-score": 4, "player-2-score": 2 });
    }
    rerender(view(changed));

    expect(score(1, "4")).toHaveClass("score-button--selected");
    expect(score(2, "1")).toHaveClass("score-button--selected");
    expect(forfeit).toBeChecked();
    expect(onSaveMatch).not.toHaveBeenCalled();

    // 開いている試合の保存された結果が変わったときは、その結果を読み直す。
    const updatedCurrent = structuredClone(changed);
    Object.assign(updatedCurrent.matches[0], { status: "completed", "player-1-score": 2, "player-2-score": 4 });
    rerender(view(updatedCurrent));
    expect(score(1, "2")).toHaveClass("score-button--selected");
    expect(score(2, "4")).toHaveClass("score-button--selected");
    expect(forfeit).not.toBeChecked();
  });

  it("未入力の試合を切り替えても前の試合のスコアと不戦フラグを引き継がない", () => {
    const first: MatchRecord = { ...workspaceMatch(), "round-name": "準決勝", "group-name": "" };
    const second: MatchRecord = { ...first, "match-id": "match-2", "round-name": "決勝", "match-order": 2 };
    const onSaveMatch = vi.fn(async () => {});
    render(
      <MatchEntryFixture players={players} tournaments={[{ tournament: tournamentRecord(), matches: [first, second] }]}
        selectedTournamentId="tournament-1" isBusy={false} onSelectTournament={vi.fn()}
        onSaveMatch={onSaveMatch} onFinalizePreliminary={vi.fn(async () => {})}
        onFinalizeTournament={vi.fn(async () => {})} />,
    );
    const score = (player: number, value: string) =>
      within(screen.getByLabelText(`対戦者${player}のスコア`)).getByRole("button", { name: value });
    const forfeit = screen.getByRole("checkbox", { name: /不戦試合/ });
    fireEvent.click(score(1, "4"));
    fireEvent.click(score(2, "1"));
    fireEvent.click(forfeit);
    expect(score(1, "4")).toHaveClass("score-button--selected");
    expect(score(2, "1")).toHaveClass("score-button--selected");
    expect(forfeit).toBeChecked();

    for (const [button, index] of [[/^2\s*決勝/, 2], [/^1\s*準決勝/, 1]] as const) {
      fireEvent.click(screen.getByRole("button", { name: button }));
      expect(screen.getByText(`入力 ${index}/2`)).toBeInTheDocument();
      expect(score(1, "4")).not.toHaveClass("score-button--selected");
      expect(score(2, "1")).not.toHaveClass("score-button--selected");
      expect(forfeit).not.toBeChecked();
    }
    expect(onSaveMatch).not.toHaveBeenCalled();
  });

  it.each(["success", "error"] as const)("別の試合を選ぶと、前の保存の%sが選択・入力・エラーを変えない", async (outcome) => {
    const first: MatchRecord = { ...workspaceMatch(), "round-name": "準々決勝", "group-name": "" };
    const second: MatchRecord = { ...first, "match-id": "match-2", "round-name": "準決勝", "match-order": 2 };
    const third: MatchRecord = { ...first, "match-id": "match-3", "round-name": "決勝", "match-order": 3 };
    const tournament = tournamentRecord();
    let resolveSave!: () => void;
    let rejectSave!: (error: Error) => void;
    const deferred = new Promise<void>((resolve, reject) => { resolveSave = resolve; rejectSave = reject; });
    const onSaveMatch = vi.fn((_id: string, _match: MatchRecord) => deferred);
    const view = (matches: MatchRecord[], isBusy: boolean) => (
      <MatchEntryFixture players={players} tournaments={[{ tournament, matches }]} selectedTournamentId="tournament-1"
        isBusy={isBusy} onSelectTournament={vi.fn()} onSaveMatch={onSaveMatch}
        onFinalizePreliminary={vi.fn(async () => {})} onFinalizeTournament={vi.fn(async () => {})} />
    );
    const matches = [first, second, third];
    const { rerender } = render(view(matches, false));
    const score = (player: number, value: string) =>
      within(screen.getByLabelText(`対戦者${player}のスコア`)).getByRole("button", { name: value });
    fireEvent.click(score(1, "4"));
    fireEvent.click(score(2, "1"));
    fireEvent.click(screen.getByRole("button", { name: "結果を保存して次へ" }));
    expect(onSaveMatch).toHaveBeenCalledTimes(1);
    rerender(view(matches, true));
    fireEvent.click(screen.getByRole("button", { name: /^3\s*決勝/ }));
    fireEvent.click(score(1, "2"));
    expect(screen.getByText("入力 3/3")).toBeInTheDocument();
    await act(async () => {
      if (outcome === "success") resolveSave();
      else rejectSave(new Error("前の試合を保存できませんでした"));
    });
    rerender(view(outcome === "success" ? [onSaveMatch.mock.calls[0][1], second, third] : matches, false));
    expect(screen.getByText("入力 3/3")).toBeInTheDocument();
    expect(score(1, "2")).toHaveClass("score-button--selected");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("最後の試合の保存が反映されたら、先頭の未入力試合へ戻る", async () => {
    const first: MatchRecord = { ...workspaceMatch(), "round-name": "準決勝", "group-name": "" };
    const last: MatchRecord = { ...first, "match-id": "match-2", "round-name": "決勝", "match-order": 2 };
    const tournament = tournamentRecord();
    const onSaveMatch = vi.fn(async (_id: string, _updatedMatch: MatchRecord) => {});
    const renderView = (matches: MatchRecord[]) => (
      <MatchEntryFixture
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
    const first = { tournament: tournamentRecord(), matches: [workspaceMatch()] };
    const second = {
      tournament: { ...tournamentRecord(), "tournament-id": "tournament-2", "tournament-name": "切替先の大会" },
      matches: [{ ...workspaceMatch(), "match-id": "match-other" }],
    };
    let rejectSave!: (reason: Error) => void;
    const onSaveMatch = vi.fn(() => new Promise<void>((_resolve, reject) => { rejectSave = reject; }));
    const view = (id: string) => (
      <MatchEntryFixture players={players} tournaments={[first, second]} selectedTournamentId={id}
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
      matches: [workspaceMatch()],
    };

    render(
      <MatchEntryFixture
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
      ...workspaceMatch(), "match-id": "tie-" + index,
      "player-1-management-id": id, "player-2-management-id": ids[(index + 1) % ids.length],
      "player-1-score": 4, "player-2-score": 0, "match-order": index + 1, status: "completed",
    })),
  };
}

it("同率ダイアログの中だけでTab移動し、Escで確定せず元のボタンへ戻る", () => {
  const bundle = makeTiedGroup();
  const finalize = vi.fn(async () => {});
  render(
    <MatchEntryFixture players={players} tournaments={[bundle]} selectedTournamentId="tournament-1"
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

it("同率ダイアログを閉じるとき元のボタンが無効なら結果入力の見出しへ戻る", () => {
  const bundle = makeTiedGroup();
  const finalize = vi.fn(async () => {});
  const view = (isBusy: boolean) => (
    <MatchEntryFixture players={players} tournaments={[bundle]} selectedTournamentId="tournament-1"
      isBusy={isBusy} onSelectTournament={vi.fn()} onSaveMatch={vi.fn()} onFinalizePreliminary={finalize}
      onFinalizeTournament={vi.fn()} />
  );
  const { rerender } = render(view(false));
  const trigger = screen.getByRole("button", { name: /順位を確認・確定/ });
  fireEvent.click(trigger);
  const modal = screen.getByRole("dialog");
  rerender(view(true));
  expect(trigger).toBeDisabled();
  fireEvent.keyDown(modal, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "結果入力" })).toHaveFocus();
  expect(finalize).not.toHaveBeenCalled();
});

it("同率の並べ替え操作が無効になったら同じ選手のもう一方へフォーカスし、表示順で確定する", async () => {
  const bundle = makeTiedGroup();
  const finalize = vi.fn(async (_tournament: TournamentRecord) => {});
  const view = (current: TournamentBundle) => (
    <MatchEntryFixture players={players} tournaments={[current]} selectedTournamentId="tournament-1"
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
    <MatchEntryFixture players={players} tournaments={[bundle]} selectedTournamentId="tournament-1"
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

it("別々の完全同率組は個別のじゃんけん欄に分け、組をまたぐ移動はできない", async () => {
  const ids = ["player-a", "player-b", "player-c", "player-d", "player-e", "player-f"];
  const pairs = [[0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 3],
    ...[0, 1, 2].flatMap(a => [3, 4, 5].map(b => [a, b]))];
  const bundle = {
    tournament: { ...tournamentRecord(), "participant-ids": ids, "preliminary-groups": { A: ids }, "preliminary-match-count": 5 },
    matches: pairs.map(([a, b], index) => ({ ...workspaceMatch(), "match-id": `tie-${index}`,
      "player-1-management-id": ids[a], "player-2-management-id": ids[b], "player-1-score": 4, "player-2-score": 0,
      "match-order": index + 1, status: "completed" as const })),
  };
  const finalize = vi.fn(async (_tournament: TournamentRecord) => {});
  render(<MatchEntryFixture players={players} tournaments={[bundle]} selectedTournamentId="tournament-1" isBusy={false}
    onSelectTournament={vi.fn()} onSaveMatch={vi.fn()} onFinalizePreliminary={finalize} onFinalizeTournament={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /順位を確認・確定/ }));
  const modal = screen.getByRole("dialog");
  expect(within(modal).getByRole("heading", { name: "同率組 1" })).toBeInTheDocument();
  expect(within(modal).getByRole("heading", { name: "同率組 2" })).toBeInTheDocument();
  expect(within(modal).getByRole("button", { name: "player-cを下へ" })).toBeDisabled();
  expect(within(modal).getByRole("button", { name: "player-dを上へ" })).toBeDisabled();
  fireEvent.click(within(modal).getByRole("button", { name: "player-b｜ベータを上へ" }));
  fireEvent.click(within(modal).getByRole("button", { name: "player-eを上へ" }));
  fireEvent.click(within(modal).getByRole("button", { name: "この順で確定" }));
  await waitFor(() => expect(finalize).toHaveBeenCalledTimes(1));
  expect(finalize.mock.calls[0][0]["confirmed-preliminary-rankings"].A).toEqual([ids[1], ids[0], ids[2], ids[4], ids[3], ids[5]]);
});

it("確定済み大会の順位は保存済み順を優先し、ルール変更で並び替えない", () => {
  const bundle = { tournament: { ...tournamentRecord(), "preliminary-finalized-at": "2026-10-08T10:00:00Z",
    "confirmed-preliminary-rankings": { A: ["player-b", "player-a"] } },
    matches: [{ ...workspaceMatch(), "player-1-score": 4, "player-2-score": 0, status: "completed" as const }] };
  render(<MatchEntryFixture players={players} tournaments={[bundle]} selectedTournamentId="tournament-1" isBusy={false}
    onSelectTournament={vi.fn()} onSaveMatch={vi.fn()} onFinalizePreliminary={vi.fn()} onFinalizeTournament={vi.fn()} />);
  const rows = within(screen.getByRole("article")).getAllByRole("listitem");
  expect(rows[0]).toHaveTextContent("ベータ");
  expect(rows[1]).toHaveTextContent("アルファ");
});

it("理由のない試合結果保存の失敗も知らせ、同じカードと得点で再試行できる", async () => {
  const onSaveMatch = vi.fn(async (_tournamentId: string, _match: MatchRecord) => {})
    .mockRejectedValueOnce(new Error("   "));
  render(<MatchEntryFixture
    players={players} tournaments={[{ tournament: tournamentRecord(), matches: [workspaceMatch()] }]}
    selectedTournamentId="tournament-1" isBusy={false} onSelectTournament={vi.fn()}
    onSaveMatch={onSaveMatch} onFinalizePreliminary={vi.fn()} onFinalizeTournament={vi.fn()}
  />);
  fireEvent.click(within(screen.getByLabelText("対戦者1のスコア")).getByRole("button", { name: "4" }));
  fireEvent.click(within(screen.getByLabelText("対戦者2のスコア")).getByRole("button", { name: "1" }));
  const saveButton = screen.getByRole("button", { name: "結果を保存して次へ" });
  fireEvent.click(saveButton);
  expect(await screen.findByRole("alert")).toHaveTextContent("結果を保存できませんでした。");

  await act(async () => fireEvent.click(saveButton));
  expect(onSaveMatch).toHaveBeenCalledTimes(2);
  expect(onSaveMatch).toHaveBeenLastCalledWith("tournament-1", expect.objectContaining({
    "match-id": "match-1", "player-1-score": 4, "player-2-score": 1,
  }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("閲覧専用の結果画面で順位の確定操作は無効、確定済み順位・大会状態は閲覧できる", () => {
  const callbacks = {
    onSelectTournament: vi.fn(), onSaveMatch: vi.fn(async () => {}),
    onFinalizePreliminary: vi.fn(async () => {}), onFinalizeTournament: vi.fn(async () => {}),
  };
  const pre = tournamentRecord();
  const complete: MatchRecord = { ...workspaceMatch(), status: "completed", "player-1-score": 4, "player-2-score": 0 };
  function view(tournament: TournamentRecord, match: MatchRecord) {
    return <MatchEntryFixture players={players} tournaments={[{ tournament, matches: [match] }]}
      selectedTournamentId={pre["tournament-id"]} isBusy={false}
      canEditTournament={() => false} {...callbacks} />;
  }
  const { rerender } = render(view(pre, workspaceMatch()));
  const confirm = screen.getByRole("button", { name: /予選順位を確認・確定/ });
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  expect(callbacks.onFinalizePreliminary).not.toHaveBeenCalled();
  expect(screen.queryByRole("article")).not.toBeInTheDocument();

  rerender(view({ ...pre, "preliminary-finalized-at": "2026-10-08T10:00:00Z", "finalized-at": "2026-10-08T11:00:00Z" }, complete));
  expect(screen.getByText("順位確定済み")).toBeInTheDocument();
  expect(screen.getByText("この大会は確定済みです。")).toBeInTheDocument();
  expect(within(screen.getByRole("article")).getAllByRole("listitem")[0]).toHaveTextContent("アルファ");
  expect(screen.queryByRole("button", { name: "大会を確定してレートを更新" })).not.toBeInTheDocument();
  expect(callbacks.onFinalizeTournament).not.toHaveBeenCalled();
});
