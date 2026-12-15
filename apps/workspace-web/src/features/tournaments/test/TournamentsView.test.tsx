import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { workspaceTournament } from "@workspace/test/fixtures/workspaceTournament";
import { TournamentsView } from "../TournamentsView";
import * as creationModel from "../tournamentCreationModel";
import * as updateModel from "../tournamentUpdateModel";
import { tournamentPlayer } from "./fixtures/tournamentPlayer";

function players(count: number) {
  return Array.from({ length: count }, (_, index) => tournamentPlayer(`p${index + 1}`, `選手${index + 1}`));
}

function selectParticipants(count: number) {
  for (let index = 1; index <= count; index += 1) {
    fireEvent.click(screen.getByLabelText(new RegExp(`選手${index}$`)));
  }
}

describe("TournamentsView", () => {
  it("参加予定人数入力を使わず、チェック人数から8人大会を自動構成する", () => {
    render(
      <TournamentsView
        players={players(9)}
        ratingStates={{}}
        tournaments={[]}
        isBusy={false}
        onCreate={vi.fn(async () => {})}
        onOpen={vi.fn()}
        onDelete={vi.fn(async () => {})}
        onUpdate={vi.fn(async () => {})}
      />,
    );

    expect(screen.queryByLabelText("参加予定人数")).not.toBeInTheDocument();
    selectParticipants(8);

    expect(screen.getByText("参加者（8名）")).toBeInTheDocument();
    const leagueCount = screen.getByLabelText("予選リーグ数") as HTMLSelectElement;
    expect(leagueCount.value).toBe("1");
    expect(leagueCount).toBeDisabled();

    const matchCount = screen.getByLabelText("8人リーグ：1人あたり予選試合数") as HTMLSelectElement;
    expect(matchCount.value).toBe("7");
    expect(matchCount).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "総当たり表を作成" }));
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("9人を選ぶとA5/B4の2リーグにして、配置未抽選でも作成時に自動配置する", async () => {
    const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
    render(
      <TournamentsView
        players={players(9)}
        ratingStates={{}}
        tournaments={[]}
        isBusy={false}
        onCreate={onCreate}
        onOpen={vi.fn()}
        onDelete={vi.fn(async () => {})}
        onUpdate={vi.fn(async () => {})}
      />,
    );

    fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "9人大会" } });
    selectParticipants(9);

    expect((screen.getByLabelText("予選リーグ数") as HTMLSelectElement).value).toBe("2");
    expect(screen.getByText(/5名.*4名/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "配置を確定して大会を作成" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));

    const created = onCreate.mock.calls[0]?.[0];
    expect(created?.tournament["participant-ids"]).toHaveLength(9);
    expect(created?.tournament["preliminary-league-count"]).toBe(2);
    expect(created?.tournament["preliminary-groups"].A).toHaveLength(5);
    expect(created?.tournament["preliminary-groups"].B).toHaveLength(4);
    expect(created?.matches.length).toBeGreaterThan(0);
  });
  it("作成時に決勝進出枠・3位決定戦・ベイ情報収集を大会ごとに設定する", async () => {
    const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
    render(
      <TournamentsView
        players={players(8)}
        ratingStates={{}}
        tournaments={[]}
        isBusy={false}
        onCreate={onCreate}
        onOpen={vi.fn()}
        onDelete={vi.fn(async () => {})}
        onUpdate={vi.fn(async () => {})}
      />,
    );
    fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "自由進出大会" } });
    selectParticipants(8);
    const countSelect = screen.getByLabelText("Aリーグ：決勝進出数") as HTMLSelectElement;
    expect(countSelect.value).toBe("4");
    fireEvent.change(countSelect, { target: { value: "2" } });
    fireEvent.click(screen.getByLabelText("決勝トーナメントで3位決定戦を行う"));
    fireEvent.click(screen.getByLabelText("ベイのデータを収集する（採用3ベイ登録・パーツ統計）"));
    fireEvent.click(screen.getByRole("button", { name: "配置を確定して大会を作成" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    const bundle = onCreate.mock.calls[0][0];
    const created = bundle.tournament;
    expect(bundle.matches).toHaveLength(28);
    expect(created["finals-advance-counts"]).toEqual({ A: 2 });
    expect(created["finals-third-place-match"]).toBe(false);
    expect(created["collect-bey-data"]).toBe(false);
  });

  it("作成時の進出数が既定のままなら固定トーナメント配置を維持する", async () => {
    const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
    render(
      <TournamentsView
        players={players(8)}
        ratingStates={{}}
        tournaments={[]}
        isBusy={false}
        onCreate={onCreate}
        onOpen={vi.fn()}
        onDelete={vi.fn(async () => {})}
        onUpdate={vi.fn(async () => {})}
      />,
    );
    fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "標準大会" } });
    selectParticipants(8);
    fireEvent.click(screen.getByRole("button", { name: "配置を確定して大会を作成" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    const created = onCreate.mock.calls[0][0].tournament;
    expect(created["finals-advance-counts"]).toBeUndefined();
    expect(created["finals-third-place-match"]).toBe(true);
    expect(created["collect-bey-data"]).toBe(true);
  });


  it("作成と編集を別表示し、大会名だけの更新は構成変更確認を行わない", async () => {
    const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
    const onUpdate = vi.fn(async () => {});
    const props = {
      players: players(2), ratingStates: {}, isBusy: false,
      onCreate, onUpdate, onOpen: vi.fn(), onDelete: vi.fn(async () => {}),
    };
    const { rerender } = render(<TournamentsView {...props} mode="create" tournaments={[]} />);
    expect(screen.queryByRole("heading", { name: "大会情報を修正" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "元の大会名" } });
    fireEvent.change(screen.getByLabelText("開催日"), { target: { value: "2026-04-05" } });
    fireEvent.change(screen.getByLabelText("大会形式"), { target: { value: "tournament-only" } });
    selectParticipants(2);
    fireEvent.click(screen.getByRole("button", { name: "シードを確定して大会を作成" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledOnce());
    const [created] = onCreate.mock.calls[0]!;
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      rerender(<TournamentsView {...props} mode="edit" tournaments={[created]}
        selectedTournamentId={created.tournament["tournament-id"]} />);
      expect(screen.queryByRole("heading", { name: "新しい大会" })).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "大会の管理者設定" })).not.toBeInTheDocument();
      expect(screen.getByLabelText("開催日")).toHaveValue("2026-04-05");
      expect(screen.getByLabelText("大会形式")).toHaveValue("tournament-only");
      fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "変更後の大会名" } });
      fireEvent.click(screen.getByRole("button", { name: "大会設定の変更を反映" }));
      await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({
        "tournament-id": created.tournament["tournament-id"], "tournament-name": "変更後の大会名",
      })));
      expect(confirm).not.toHaveBeenCalled();
    } finally {
      confirm.mockRestore();
    }
  });
  it("修正で9人目を追加するとA/Bに再編し、明示確認をした場合だけ保存する", async () => {
    const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
    const onUpdate = vi.fn(async (_input: unknown) => {});
    const props = { players: players(9), ratingStates: {}, isBusy: false, onCreate, onUpdate,
      onOpen: vi.fn(), onDelete: vi.fn(async () => {}) };
    const { rerender } = render(<TournamentsView {...props} mode="create" tournaments={[]} />);
    fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "合成の予選大会" } });
    selectParticipants(8);
    fireEvent.click(screen.getByRole("button", { name: "配置を確定して大会を作成" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledOnce());
    const [created] = onCreate.mock.calls[0];
    rerender(<TournamentsView {...props} mode="edit" tournaments={[created]}
      selectedTournamentId={created.tournament["tournament-id"]} />);
    expect(screen.getByLabelText("予選リーグ数")).toHaveValue("1");

    fireEvent.click(screen.getByLabelText(/選手9$/));
    expect(screen.getByLabelText("予選リーグ数")).toHaveValue("2");
    expect(screen.getByRole("heading", { name: /^A$/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^B$/ })).toBeInTheDocument();
    expect(screen.getAllByLabelText(/^Aリーグ .+枠$/)).toHaveLength(5);
    expect(screen.getAllByLabelText(/^Bリーグ .+枠$/)).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "抽選して再配置" }));
    const slots = screen.getAllByLabelText(/^[AB]リーグ .+枠$/) as HTMLSelectElement[];
    expect(new Set(slots.map(slot => slot.value))).toEqual(new Set(props.players.map(player => player["management-id"])));

    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    try {
      fireEvent.click(screen.getByRole("button", { name: "大会設定の変更を反映" }));
      expect(confirm).toHaveBeenCalledOnce();
      expect(onUpdate).not.toHaveBeenCalled();
      expect(screen.getByLabelText("予選リーグ数")).toHaveValue("2");

      confirm.mockReturnValue(true);
      fireEvent.click(screen.getByRole("button", { name: "大会設定の変更を反映" }));
      expect(confirm).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(onUpdate).toHaveBeenCalledOnce());
      expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({
        "tournament-id": created.tournament["tournament-id"],
        "participant-ids": props.players.map(player => player["management-id"]),
        "preliminary-league-count": 2,
        "preliminary-groups": { A: slots.slice(0, 5).map(slot => slot.value), B: slots.slice(5).map(slot => slot.value) },
      }));
    } finally {
      confirm.mockRestore();
    }
  });

  it("開催日を更新中に別大会を開くと前の失敗を別大会の入力欄に出さない", async () => {
    const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
    let rejectUpdate!: (error: Error) => void;
    const deferred = new Promise<void>((_resolve, reject) => { rejectUpdate = reject; });
    const onUpdate = vi.fn(() => deferred);
    const props = {
      players: players(8), ratingStates: {}, isBusy: false,
      onCreate, onUpdate, onOpen: vi.fn(), onDelete: vi.fn(async () => {}),
    };
    const { rerender } = render(<TournamentsView {...props} mode="create" tournaments={[]} />);
    fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "先の大会" } });
    fireEvent.change(screen.getByLabelText("開催日"), { target: { value: "2026-04-05" } });
    // 決勝のみの大会は開催日変更でシードを抽選し直すため、日付だけを変更できる予選ありの大会を使う。
    selectParticipants(8);
    fireEvent.click(screen.getByRole("button", { name: "配置を確定して大会を作成" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledOnce());
    const [created] = onCreate.mock.calls[0];
    const first: TournamentBundle = {
      ...created, tournament: { ...created.tournament, "finalized-at": "2026-04-05T10:00:00Z" },
    };
    const second: TournamentBundle = {
      ...created, tournament: { ...created.tournament, "tournament-id": "other", "tournament-name": "別大会" },
    };
    const view = (selectedTournamentId: string, isBusy: boolean) => (
      <TournamentsView {...props} mode="edit" tournaments={[first, second]}
        selectedTournamentId={selectedTournamentId} isBusy={isBusy} />
    );
    rerender(view(first.tournament["tournament-id"], false));
    fireEvent.change(screen.getByLabelText("開催日"), { target: { value: "2026-04-06" } });
    fireEvent.click(screen.getByRole("button", { name: "大会設定の変更を反映" }));
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({
      "tournament-id": first.tournament["tournament-id"], "held-on": "2026-04-06",
    }));
    rerender(view("other", true));
    fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "別大会の編集中の名前" } });
    await act(async () => rejectUpdate(new Error("先の大会の再計算に失敗")));
    expect(screen.getByLabelText("大会名")).toHaveValue("別大会の編集中の名前");
    expect(screen.queryByText("先の大会の再計算に失敗")).not.toBeInTheDocument();
  });

  it("編集時はシードとベスト4に同じ選手名を使い、名簿にないIDはそのまま表示する", async () => {
    const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
    const roster = players(2);
    const props = {
      ratingStates: {}, isBusy: false, onCreate, onUpdate: vi.fn(async () => {}),
      onOpen: vi.fn(), onDelete: vi.fn(async () => {}),
    };
    const { rerender } = render(<TournamentsView {...props} players={roster} mode="create" tournaments={[]} />);
    fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "合成シード大会" } });
    fireEvent.change(screen.getByLabelText("大会形式"), { target: { value: "tournament-only" } });
    selectParticipants(2);
    fireEvent.click(screen.getByRole("button", { name: "シードを確定して大会を作成" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledOnce());
    const [created] = onCreate.mock.calls[0];
    const edited = { ...props, mode: "edit" as const, tournaments: [created], selectedTournamentId: created.tournament["tournament-id"] };
    const updatedRoster = [{ ...roster[0], "player-name": "選手一" }];
    rerender(<TournamentsView {...edited} players={updatedRoster} />);

    const seeds = within(screen.getByRole("group", { name: "トーナメントシード" }));
    expect(seeds.getAllByRole("listitem").map((item) => item.textContent?.split("｜")[1]).sort()).toEqual(["p2", "選手一"]);
    const firstPlace = within(screen.getByRole("combobox", { name: "1位" }));
    expect(firstPlace.getAllByRole("option").map((option) => option.textContent)).toEqual(["未設定", "選手一", "p2"]);

    rerender(<TournamentsView {...edited} players={[{ ...updatedRoster[0], "player-name": "" }]} />);
    expect(seeds.getAllByRole("listitem").map((item) => item.textContent?.split("｜")[1]).sort()).toEqual(["", "p2"]);
    expect(firstPlace.getAllByRole("option").map((option) => option.textContent)).toEqual(["未設定", "", "p2"]);
  });

});

it("新規作成の保存完了までは入力を保持し、成功後だけ日付以外をリセットする", async () => {
  let finishSave!: () => void;
  const pending = new Promise<void>(resolve => { finishSave = resolve; });
  const onCreate = vi.fn((_bundle: TournamentBundle) => pending);
  render(<TournamentsView mode="create" players={players(8)} ratingStates={{}} tournaments={[]}
    isBusy={false} onCreate={onCreate} onOpen={vi.fn()} onDelete={vi.fn(async () => {})}
    onUpdate={vi.fn(async () => {})} />);
  const name = screen.getByLabelText("大会名");
  const date = screen.getByLabelText("開催日");
  fireEvent.change(name, { target: { value: "保存確認用の合成大会" } });
  fireEvent.change(date, { target: { value: "2026-12-22" } });
  selectParticipants(8);
  fireEvent.click(screen.getByRole("button", { name: "配置を確定して大会を作成" }));
  expect(onCreate).toHaveBeenCalledOnce();
  expect(name).toHaveValue("保存確認用の合成大会");
  expect(screen.getByText("参加者（8名）")).toBeInTheDocument();

  await act(async () => finishSave());
  expect(name).toHaveValue("");
  expect(date).toHaveValue("2026-12-22");
  expect(screen.getByText("参加者（0名）")).toBeInTheDocument();
});

it("大会作成に理由なく失敗しても、名前・日付・参加者を保ってやり直せる", async () => {
  const onCreate = vi.fn(async (_bundle: TournamentBundle) => {}).mockRejectedValueOnce(new Error());
  render(<TournamentsView mode="create" players={players(8)} ratingStates={{}} tournaments={[]} isBusy={false}
    onCreate={onCreate} onUpdate={vi.fn()} onOpen={vi.fn()} onDelete={vi.fn()} />);
  const name = screen.getByLabelText("大会名");
  fireEvent.change(name, { target: { value: "合成大会の再試行" } });
  fireEvent.change(screen.getByLabelText("開催日"), { target: { value: "2026-04-05" } });
  selectParticipants(8);
  const button = screen.getByRole("button", { name: "配置を確定して大会を作成" });
  fireEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("作成できませんでした。");
  expect(name).toHaveValue("合成大会の再試行");
  expect(screen.getByText("参加者（8名）")).toBeInTheDocument();

  await act(async () => fireEvent.click(button));
  expect(onCreate).toHaveBeenCalledTimes(2);
  expect(onCreate).toHaveBeenLastCalledWith(expect.objectContaining({
    tournament: expect.objectContaining({
      "tournament-name": "合成大会の再試行", "held-on": "2026-04-05",
      "participant-ids": players(8).map(player => player["management-id"]),
    }),
  }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("大会更新の空の失敗理由を案内し、入力した日付で再試行できる", async () => {
  const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
  const onUpdate = vi.fn(async () => {}).mockRejectedValueOnce(new Error(" "));
  const props = { players: players(8), ratingStates: {}, isBusy: false,
    onCreate, onUpdate, onOpen: vi.fn(), onDelete: vi.fn() };
  const { rerender } = render(<TournamentsView {...props} mode="create" tournaments={[]} />);
  fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "合成大会の日付更新" } });
  fireEvent.change(screen.getByLabelText("開催日"), { target: { value: "2026-04-05" } });
  selectParticipants(8);
  fireEvent.click(screen.getByRole("button", { name: "配置を確定して大会を作成" }));
  await waitFor(() => expect(onCreate).toHaveBeenCalledOnce());

  const [created] = onCreate.mock.calls[0];
  rerender(<TournamentsView {...props} mode="edit" tournaments={[created]}
    selectedTournamentId={created.tournament["tournament-id"]} />);
  const day = await screen.findByLabelText("開催日");
  fireEvent.change(day, { target: { value: "2026-04-06" } });
  const button = screen.getByRole("button", { name: "大会設定の変更を反映" });
  fireEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("大会情報を更新できませんでした。");
  expect(day).toHaveValue("2026-04-06");

  await act(async () => fireEvent.click(button));
  expect(onUpdate).toHaveBeenCalledTimes(2);
  expect(onUpdate).toHaveBeenLastCalledWith(expect.objectContaining({
    "tournament-id": created.tournament["tournament-id"], "held-on": "2026-04-06",
  }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("作成データの準備で例外が起きても保存を呼ばず、同じ入力で再試行できる", async () => {
  const prepare = vi.spyOn(creationModel, "buildTournamentCreationRecord")
    .mockImplementationOnce(() => { throw new Error("合成の作成準備エラー"); });
  const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
  try {
    render(<TournamentsView mode="create" players={players(8)} ratingStates={{}} tournaments={[]} isBusy={false}
      onCreate={onCreate} onUpdate={vi.fn()} onOpen={vi.fn()} onDelete={vi.fn()} />);
    const name = screen.getByLabelText("大会名");
    const day = screen.getByLabelText("開催日");
    fireEvent.change(name, { target: { value: "準備エラーの合成大会" } });
    fireEvent.change(day, { target: { value: "2026-04-05" } });
    selectParticipants(8);
    const button = screen.getByRole("button", { name: "配置を確定して大会を作成" });
    fireEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent("合成の作成準備エラー");
    expect(name).toHaveValue("準備エラーの合成大会");
    expect(day).toHaveValue("2026-04-05");
    expect(onCreate).not.toHaveBeenCalled();

    await act(async () => fireEvent.click(button));
    expect(onCreate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      tournament: expect.objectContaining({
        "tournament-name": "準備エラーの合成大会", "held-on": "2026-04-05",
        "participant-ids": players(8).map(player => player["management-id"]),
      }),
    }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  } finally {
    prepare.mockRestore();
  }
});

it("修正データの準備で例外が起きても保存を呼ばず、同じ開催日で再試行できる", async () => {
  const prepare = vi.spyOn(updateModel, "prepareTournamentUpdate")
    .mockImplementationOnce(() => { throw new Error("合成の修正準備エラー"); });
  const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
  const onUpdate = vi.fn(async () => {});
  const props = { players: players(8), ratingStates: {}, isBusy: false,
    onCreate, onUpdate, onOpen: vi.fn(), onDelete: vi.fn() };
  try {
    const { rerender } = render(<TournamentsView {...props} mode="create" tournaments={[]} />);
    fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "準備エラーの日付更新" } });
    fireEvent.change(screen.getByLabelText("開催日"), { target: { value: "2026-04-05" } });
    selectParticipants(8);
    fireEvent.click(screen.getByRole("button", { name: "配置を確定して大会を作成" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledOnce());
    const [created] = onCreate.mock.calls[0];
    rerender(<TournamentsView {...props} mode="edit" tournaments={[created]}
      selectedTournamentId={created.tournament["tournament-id"]} />);
    const day = await screen.findByLabelText("開催日");
    fireEvent.change(day, { target: { value: "2026-04-06" } });
    const button = screen.getByRole("button", { name: "大会設定の変更を反映" });
    fireEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent("合成の修正準備エラー");
    expect(day).toHaveValue("2026-04-06");
    expect(onUpdate).not.toHaveBeenCalled();

    await act(async () => fireEvent.click(button));
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      "tournament-id": created.tournament["tournament-id"], "held-on": "2026-04-06",
    }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  } finally {
    prepare.mockRestore();
  }
});

it("作成に失敗しても、別大会の修正欄に出さず新規フォームにだけ案内する", async () => {
  let rejectCreate!: (error: Error) => void;
  const pending = new Promise<void>((_resolve, reject) => { rejectCreate = reject; });
  const onCreate = vi.fn(async (_bundle: TournamentBundle) => {}).mockImplementationOnce(async () => {})
    .mockImplementationOnce(() => pending);
  const props = {
    players: players(2), ratingStates: {}, isBusy: false, onCreate,
    onOpen: vi.fn(), onDelete: vi.fn(async () => {}), onUpdate: vi.fn(async () => {}),
  };
  const prepare = (name: string) => {
    fireEvent.change(screen.getByLabelText("大会名"), { target: { value: name } });
    fireEvent.change(screen.getByLabelText("開催日"), { target: { value: "2026-04-05" } });
    fireEvent.change(screen.getByLabelText("大会形式"), { target: { value: "tournament-only" } });
    selectParticipants(2);
    return screen.getByRole("button", { name: "シードを確定して大会を作成" });
  };
  const { rerender } = render(<TournamentsView {...props} mode="create" tournaments={[]} />);
  await act(async () => fireEvent.click(prepare("保存済みの大会")));
  const [saved] = onCreate.mock.calls[0];

  fireEvent.click(prepare("編集中の新規大会"));
  expect(onCreate).toHaveBeenCalledTimes(2);
  rerender(<TournamentsView {...props} mode="edit" tournaments={[saved]}
    selectedTournamentId={saved.tournament["tournament-id"]} />);
  fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "保存済み大会の修正中" } });
  await act(async () => rejectCreate(new Error("新規大会の作成に失敗")));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByLabelText("大会名")).toHaveValue("保存済み大会の修正中");

  rerender(<TournamentsView {...props} mode="create" tournaments={[saved]} />);
  expect(screen.getByRole("alert")).toHaveTextContent("新規大会の作成に失敗");
  expect(screen.getByLabelText("大会名")).toHaveValue("編集中の新規大会");
  expect(screen.getByRole("button", { name: "シードを確定して大会を作成" })).toBeEnabled();
});

it("大会の選択肢を表示順のまま保ち、閲覧専用大会への切替と保存は既存どおり制限する", async () => {
  const onCreate = vi.fn(async (_bundle: TournamentBundle) => {});
  const onUpdate = vi.fn(async () => {});
  const onOpen = vi.fn();
  const canEditTournament = (value: TournamentBundle["tournament"]) => value["tournament-id"] !== "fixture-read-only";
  const props = {
    players: players(2), ratingStates: {}, isBusy: false,
    onCreate, onUpdate, onOpen, onDelete: vi.fn(async () => {}), canEditTournament,
  };
  const { rerender } = render(<TournamentsView {...props} mode="create" tournaments={[]} />);
  fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "編集可能大会" } });
  fireEvent.change(screen.getByLabelText("開催日"), { target: { value: "2026-04-05" } });
  fireEvent.change(screen.getByLabelText("大会形式"), { target: { value: "tournament-only" } });
  selectParticipants(2);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "シードを確定して大会を作成" })));
  const [created] = onCreate.mock.calls[0];
  const readOnly = {
    ...created,
    tournament: { ...created.tournament,
      "tournament-id": "fixture-read-only", "tournament-name": "閲覧専用大会", "held-on": "2026-04-06" },
  };
  rerender(<TournamentsView {...props} mode="edit" selectedTournamentId={created.tournament["tournament-id"]}
    tournaments={[readOnly, created]} />);
  const select = screen.getByRole("combobox", { name: "修正する大会" });
  expect(within(select).getAllByRole("option").map(option => option.textContent))
    .toEqual(["2026-04-06｜閲覧専用大会", "2026-04-05｜編集可能大会"]);
  fireEvent.change(select, { target: { value: "fixture-read-only" } });
  expect(screen.getByRole("alert")).toHaveTextContent("この大会は閲覧専用です。");
  expect(select).toHaveValue(created.tournament["tournament-id"]);
  expect(onOpen).not.toHaveBeenCalled();
  expect(onUpdate).not.toHaveBeenCalled();
  expect(screen.queryByRole("heading", { name: "大会の管理者設定" })).not.toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("大会名"), { target: { value: "編集可能大会の修正" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "大会設定の変更を反映" })));
  expect(onUpdate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    "tournament-id": created.tournament["tournament-id"], "tournament-name": "編集可能大会の修正",
  }));
});

it("一覧の削除確認を取り消せて、了承時は対象大会の原本だけを親に渡す", () => {
  const first = {
    tournament: workspaceTournament({
      "tournament-id": "read-only", "tournament-name": "閲覧専用大会", "held-on": "2026-12-03",
      "participant-ids": ["p1", "p2"],
    }),
    matches: [],
  };
  const second = {
    tournament: workspaceTournament({
      "tournament-id": "owned", "tournament-name": "編集できる大会", "held-on": "2026-12-02",
      "participant-ids": ["p1", "p2"],
    }),
    matches: [],
  };
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const onOpen = vi.fn();
  const onDelete = vi.fn(async (_bundle: TournamentBundle) => {});
  try {
    render(<TournamentsView mode="all" players={players(2)} ratingStates={{}} tournaments={[first, second]}
      isBusy={false} canEditTournament={tournament => tournament["tournament-id"] === "owned"}
      onCreate={vi.fn()} onUpdate={vi.fn()} onOpen={onOpen} onDelete={onDelete} />);
    const readonly = screen.getByRole("button", { name: /閲覧専用大会/ }).closest("article")!;
    const owned = screen.getByRole("button", { name: /編集できる大会/ }).closest("article")!;
    expect(within(readonly).queryByRole("button", { name: "削除" })).not.toBeInTheDocument();
    fireEvent.click(within(readonly).getByRole("button", { name: /閲覧専用大会/ }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("read-only");
    const remove = within(owned).getByRole("button", { name: "削除" });
    fireEvent.click(remove);
    expect(confirm).toHaveBeenCalledWith("編集できる大会を削除しますか？");
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(remove);
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(second);
    expect(onDelete.mock.calls[0]?.[0]).toBe(second);
  } finally {
    confirm.mockRestore();
  }
});

it("総当たりのみの最終順位の案内を作成・修正の両フォームで表示する", () => {
  const note = /総当たり順位をそのまま最終順位にします。/;
  const props = { players: players(4), ratingStates: {}, isBusy: false,
    onCreate: vi.fn(), onUpdate: vi.fn(), onOpen: vi.fn(), onDelete: vi.fn() };
  const { rerender } = render(<TournamentsView {...props} mode="create" tournaments={[]} />);
  expect(screen.getByRole("checkbox", { name: "次回組み分けレート保護" })).toBeInTheDocument();
  expect(screen.getByText("ONの場合、この大会で開催前よりレートが下がった参加者は、次に参加する大会の自動組み分けで1回だけ開催前レートを使います。実レート・総当たり表・印刷物には表示しません。")).toBeInTheDocument();
  expect(screen.queryByText(note)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("大会形式"), { target: { value: "league-only" } });
  expect(screen.getByText(note)).toBeInTheDocument();

  const tournament = workspaceTournament({
    "tournament-id": "league-only-fixture", "tournament-name": "合成総当たり大会", "held-on": "2026-12-03",
    "participant-ids": ["p1", "p2", "p3", "p4"], "tournament-format": "league-only",
  });
  rerender(<TournamentsView {...props} mode="edit" tournaments={[{ tournament, matches: [] }]}
    selectedTournamentId={tournament["tournament-id"]} />);
  expect(screen.getByText(note)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("大会形式"), { target: { value: "league-and-tournament" } });
  expect(screen.getByRole("checkbox", { name: "次回組み分けレート保護" })).toBeInTheDocument();
  expect(screen.getByText("ONの場合、この大会で開催前よりレートが下がった参加者は、次に参加する大会の自動組み分けで1回だけ開催前レートを使います。実レート・総当たり表・印刷物には表示しません。")).toBeInTheDocument();
  expect(screen.queryByText(note)).not.toBeInTheDocument();
});
