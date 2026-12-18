import { workspaceTournament } from "@workspace/test/fixtures/workspaceTournament";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PartsData, TournamentRecord } from "@shared/types";
import { tournamentSelectionOptions } from "../../tournaments/tournamentSelectionOptions";
import { tournamentPlayer } from "../../tournaments/test/fixtures/tournamentPlayer";
import { BeyRegistrationView } from "../BeyRegistrationView";
import { prepareBeyTournamentSubmission } from "../beyTournamentSubmission";
import { createBeyAssemblyChecker } from "@core/beyAssembly";

const players = [
  tournamentPlayer("player-a", "アルファ"),
  tournamentPlayer("player-b", "ベータ"),
];

const partsData: PartsData = {
  version: 1,
  "updated-at": "",
  categories: [
    { "type-id": "Bl", name: "ブレード", "sort-order": 1, enabled: true },
    { "type-id": "Ra", name: "ラチェット", "sort-order": 2, enabled: true },
    { "type-id": "Bi", name: "ビット", "sort-order": 3, enabled: true },
  ],
  parts: ["a", "b", "c"].flatMap((suffix, index) => ([
    { "part-id": `Bl-${suffix}`, "type-id": "Bl", "part-name-id": String(index + 1), name: `ブレード${suffix.toUpperCase()}`, enabled: true },
    { "part-id": `Ra-${suffix}`, "type-id": "Ra", "part-name-id": String(index + 1), name: `ラチェット${suffix.toUpperCase()}`, enabled: true },
    { "part-id": `Bi-${suffix}`, "type-id": "Bi", "part-name-id": String(index + 1), name: `ビット${suffix.toUpperCase()}`, enabled: true },
  ])),
};

function tournamentRecord(): TournamentRecord {
  return workspaceTournament({
    "tournament-id": "tournament-1",
    "tournament-name": "テスト大会",
    "held-on": "2026-09-13",
    "participant-ids": ["player-a", "player-b"],
    "preliminary-groups": { A: ["player-a", "player-b"] },
    "bey-entries": {
      "player-a": [
        { parts: ["Bl-a", "Ra-a", "Bi-a"] },
        { parts: ["Bl-b", "Ra-b", "Bi-b"] },
        { parts: ["Bl-c", "Ra-c", "Bi-c"] },
      ],
      "player-b": [
        { parts: ["Bl-a", "Ra-a", "Bi-a"] },
        { parts: ["Bl-b", "Ra-b", "Bi-b"] },
        { parts: ["Bl-c", "Ra-c", "Bi-c"] },
      ],
    },
  });
}

function renderView(
  onSaveTournament = vi.fn(async () => {}),
  tournament = tournamentRecord(),
  onOpenResults = vi.fn(),
  integrated = false,
) {
  const result = render(
    <BeyRegistrationView
      players={players}
      tournament={tournament}
      tournamentOptions={tournamentSelectionOptions([{ tournament }])}
      selectedTournamentId="tournament-1"
      partsData={partsData}
      isBusy={false}
      integrated={integrated}
      onSelectTournament={vi.fn()}
      onSaveTournament={onSaveTournament}
      onOpenResults={onOpenResults}
    />,
  );

  return { ...result, onSaveTournament, onOpenResults };
}

describe("BeyRegistrationView", () => {

  it("ベイデータ収集OFFの大会では入力欄を出さず結果入力へ進める", () => {
    const onOpenResults = vi.fn();
    const onSaveTournament = vi.fn(async () => {});
    renderView(
      onSaveTournament,
      { ...tournamentRecord(), "collect-bey-data": false },
      onOpenResults,
    );
    expect(screen.getByText("この大会はベイデータを収集しません")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "採用ベイ登録" })).toBeInTheDocument();
    expect(screen.queryByLabelText("ベイ1のパーツ名")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "結果入力へ進む" }));
    expect(onOpenResults).toHaveBeenCalledWith("tournament-1");
    expect(onSaveTournament).not.toHaveBeenCalled();
  });

  it("ベイ未登録でも結果入力へ進める", async () => {
    const onOpenResults = vi.fn();
    const tournament = {
      ...tournamentRecord(),
      "bey-entries": {},
    };
    renderView(vi.fn(async () => {}), tournament, onOpenResults);

    expect(screen.getByRole("region", { name: "採用ベイ登録" })).toBeInTheDocument();
    const openResultsButton = await screen.findByRole("button", { name: "結果入力を開始" });
    expect(openResultsButton).toBeEnabled();

    fireEvent.click(openResultsButton);
    expect(onOpenResults).toHaveBeenCalledWith("tournament-1");
  });
  it("パーツ種類はすべてを初期値にし、全パーツ候補から選ぶと種類も反映する", async () => {
    // 未登録の選手を選び、最初から全パーツが検索候補に出ることを確認します。
    const tournament = { ...tournamentRecord(), "bey-entries": {} };
    const { container } = renderView(vi.fn(async () => {}), tournament);

    const typeSelect = await screen.findByLabelText("ベイ1のパーツ種類") as HTMLSelectElement;
    const partInput = screen.getByLabelText("ベイ1のパーツ名");
    const dataList = container.querySelector("#parts-0");

    expect(typeSelect.value).toBe("all-parts");
    expect(dataList?.querySelectorAll("option")).toHaveLength(9);

    fireEvent.change(partInput, { target: { value: "ラチェットA" } });

    expect(typeSelect.value).toBe("Ra");
  });

  it("Cloudflare版は上位リーグから帳票順に進み、旧結果移動ボタンを表示しない", async () => {
    const onSave = vi.fn(async () => {});
    const tournament: TournamentRecord = {
      ...tournamentRecord(), "preliminary-league-count": 2,
      "preliminary-groups": { B: ["player-a"], A: ["player-b"] },
    };
    renderView(onSave, tournament, vi.fn(), true);
    await screen.findByRole("heading", { name: "ベータ" });
    expect(screen.getByRole("heading", { name: "グレードリーグ" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "オープンリーグ" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "結果入力を開始" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "この人の3ベイを保存" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("heading", { name: "アルファ" })).toBeInTheDocument();
  });

  it.each([
    ["未完了", ["Bl-c", "Ra-c"]],
    ["未登録", []],
  ] as const)("3ベイが揃わない選手は完了に含めず、一覧でも%sと表示する", (label, parts) => {
    const tournament = tournamentRecord();
    const entries = tournament["bey-entries"]["player-a"];
    tournament["bey-entries"]["player-a"] = entries.map((bey, index) => {
      if (index === 2 || !parts.length) return { parts: [...parts] };
      return bey;
    });
    renderView(vi.fn(async () => {}), tournament);
    expect(screen.getByText("1/2名完了")).toBeInTheDocument();
    const first = screen.getByRole("button", { name: /アルファ/ });
    expect(first).toHaveTextContent(label);
    expect(first).not.toHaveTextContent("✓");
    const second = screen.getByRole("button", { name: /ベータ/ });
    expect(second).toHaveTextContent("登録済み");
    expect(second).toHaveTextContent("✓");
  });

  it("保存後は登録済みでも参加者一覧の次の人へ進む", async () => {
    const onSaveTournament = vi.fn(async () => {});
    renderView(onSaveTournament);

    await screen.findByRole("heading", { name: "アルファ" });
    fireEvent.click(screen.getByRole("button", { name: "この人の3ベイを保存" }));

    await waitFor(() => {
      expect(onSaveTournament).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByRole("heading", { name: "ベータ" })).toBeInTheDocument();
  });

  it.each(["他の選手の登録", "大会名"] as const)("%sだけが変わっても編集中のベイと検索を保持する", async (change) => {
    const tournament = tournamentRecord();
    const onSaveTournament = vi.fn(async () => {});
    const makeView = (record: TournamentRecord) => (
      <BeyRegistrationView players={players} tournament={record} tournamentOptions={tournamentSelectionOptions([{ tournament: record }])}
        selectedTournamentId={record["tournament-id"]} partsData={partsData} isBusy={false}
        onSelectTournament={vi.fn()} onSaveTournament={onSaveTournament} onOpenResults={vi.fn()} />
    );
    const { rerender } = render(makeView(tournament));
    await screen.findByRole("heading", { name: "アルファ" });
    const search = screen.getByLabelText("ベイ1のパーツ名");
    const type = screen.getByLabelText("ベイ1のパーツ種類");
    fireEvent.click(screen.getByRole("button", { name: /ブレードA.*Bl-a/ }));
    fireEvent.change(search, { target: { value: "ブレードB" } });
    expect(type).toHaveValue("Bl");
    expect(screen.queryByRole("button", { name: /ブレードA.*Bl-a/ })).not.toBeInTheDocument();

    // 同じ内容の選手データも取得し直すので、配列の参照だけで判定できない。
    const refreshed = structuredClone(tournament);
    if (change === "他の選手の登録") {
      refreshed["bey-entries"]["player-b"] = [{ parts: ["Bl-b"] }];
    } else {
      refreshed["tournament-name"] = "更新した大会名";
    }
    rerender(makeView(refreshed));

    expect(search).toHaveValue("ブレードB");
    expect(type).toHaveValue("Bl");
    expect(screen.queryByRole("button", { name: /ブレードA.*Bl-a/ })).not.toBeInTheDocument();
    expect(onSaveTournament).not.toHaveBeenCalled();

    const changedSelectionData = structuredClone(refreshed);
    changedSelectionData["bey-entries"]["player-a"] = [{ parts: ["Bl-a"] }];
    rerender(makeView(changedSelectionData));
    expect(screen.getByLabelText("ベイ1のパーツ名")).toHaveValue("");
    expect(screen.getByLabelText("ベイ1のパーツ種類")).toHaveValue("all-parts");
    expect(screen.getByRole("button", { name: /ブレードA.*Bl-a/ })).toBeInTheDocument();
    expect(onSaveTournament).not.toHaveBeenCalled();
  });

  it("選手や大会を切り替えると編集中のベイと検索を引き継がない", async () => {
    const tournament = tournamentRecord();
    const makeView = (record: TournamentRecord) => (
      <BeyRegistrationView players={players} tournament={record} tournamentOptions={tournamentSelectionOptions([{ tournament: record }])}
        selectedTournamentId={record["tournament-id"]} partsData={partsData} isBusy={false}
        onSelectTournament={vi.fn()} onSaveTournament={vi.fn(async () => {})} onOpenResults={vi.fn()} />
    );
    const { rerender } = render(makeView(tournament));
    await screen.findByRole("heading", { name: "アルファ" });
    const editFirstBey = () => {
      fireEvent.click(screen.getByRole("button", { name: /ブレードA.*Bl-a/ }));
      fireEvent.change(screen.getByLabelText("ベイ1のパーツ名"), { target: { value: "ブレードB" } });
      expect(screen.getByLabelText("ベイ1のパーツ種類")).toHaveValue("Bl");
      expect(screen.queryByRole("button", { name: /ブレードA.*Bl-a/ })).not.toBeInTheDocument();
    };
    const expectFreshEditor = () => {
      expect(screen.getByLabelText("ベイ1のパーツ名")).toHaveValue("");
      expect(screen.getByLabelText("ベイ1のパーツ種類")).toHaveValue("all-parts");
      expect(screen.getByRole("button", { name: /ブレードA.*Bl-a/ })).toBeInTheDocument();
    };

    editFirstBey();
    fireEvent.click(screen.getByRole("button", { name: /ベータ/ }));
    expect(await screen.findByRole("heading", { name: "ベータ" })).toBeInTheDocument();
    expectFreshEditor();

    editFirstBey();
    const nextTournament = { ...structuredClone(tournament), "tournament-id": "tournament-2" };
    rerender(makeView(nextTournament));
    expect(screen.getByLabelText("大会")).toHaveValue("tournament-2");
    // 同じ選手の同じ保存済み構成でも、大会が変われば前の入力を残さない。
    expect(screen.getByRole("heading", { name: "ベータ" })).toBeInTheDocument();
    expectFreshEditor();
  });
});

it("ベイの保存失敗に理由がなくても案内を出し、同じ選手の構成を保存し直せる", async () => {
  const onSaveTournament = vi.fn(async () => {}).mockRejectedValueOnce(new Error());
  renderView(onSaveTournament);
  expect(await screen.findByRole("heading", { name: "アルファ" })).toBeInTheDocument();
  const save = screen.getByRole("button", { name: "この人の3ベイを保存" });
  fireEvent.click(save);
  expect(await screen.findByRole("alert")).toHaveTextContent("ベイを保存できませんでした。");
  expect(screen.getByRole("heading", { name: "アルファ" })).toBeInTheDocument();
  expect(save).toBeEnabled();

  fireEvent.click(save);
  expect(await screen.findByRole("heading", { name: "ベータ" })).toBeInTheDocument();
  expect(onSaveTournament).toHaveBeenCalledTimes(2);
  expect(onSaveTournament.mock.calls[1]).toEqual(onSaveTournament.mock.calls[0]);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("300点のパーツ一覧は検索入力では再索引せず、新しい名前と登録状況は反映する", async () => {
  const catalog: PartsData["parts"] = [
    ...partsData.parts,
    ...Array.from({ length: 300 - partsData.parts.length }, (_, index) => ({
      "part-id": `Bl-synthetic-${index}`, "type-id": "Bl", "part-name-id": `synthetic-${index}`,
      name: `合成候補${index}`, enabled: true,
    })),
  ];
  const reads = vi.spyOn(catalog, "map");
  const tournament = tournamentRecord();
  const props = {
    players, tournament, tournamentOptions: tournamentSelectionOptions([{ tournament }]),
    selectedTournamentId: tournament["tournament-id"], isBusy: false,
    onSelectTournament: vi.fn(), onSaveTournament: vi.fn(async () => {}), onOpenResults: vi.fn(),
  };
  const { rerender } = render(<BeyRegistrationView {...props} partsData={{ ...partsData, parts: catalog }} />);
  expect(await screen.findByRole("heading", { name: "アルファ" })).toBeInTheDocument();
  expect(screen.getByText("2/2名完了")).toBeInTheDocument();
  expect(reads).toHaveBeenCalled();
  reads.mockClear();

  const search = screen.getByLabelText("ベイ1のパーツ名");
  for (const value of ["候", "候補", "候補を検索"]) fireEvent.change(search, { target: { value } });
  expect(search).toHaveValue("候補を検索");
  expect(reads).not.toHaveBeenCalled();

  rerender(<BeyRegistrationView {...props} partsData={{ ...partsData, parts: catalog.map(part =>
    part["part-id"] === "Bl-a" ? { ...part, name: "更新した合成ブレードA" } : part,
  ) }} />);
  expect(screen.getByRole("button", { name: /更新した合成ブレードA.*Bl-a/ })).toBeInTheDocument();
  expect(screen.getByText("2/2名完了")).toBeInTheDocument();
  reads.mockRestore();
});

it("未選択なら候補の順番と選択先を保ち、未選択の大会情報を表示しない", () => {
  const current = tournamentRecord();
  const other = {
    ...current, "tournament-id": "tournament-2", "tournament-name": "別大会", "held-on": "2026-08-08",
  };
  const onSelectTournament = vi.fn();
  const onSaveTournament = vi.fn(async () => {});
  const renderSelection = (tournament: TournamentRecord | null) => (
    <BeyRegistrationView players={players} tournament={tournament}
      tournamentOptions={tournamentSelectionOptions([{ tournament: other }, { tournament: current }])}
      selectedTournamentId={tournament?.["tournament-id"] ?? ""} partsData={partsData} isBusy={false}
      onSelectTournament={onSelectTournament} onSaveTournament={onSaveTournament} onOpenResults={vi.fn()} />
  );
  const { rerender } = render(renderSelection(null));
  const options = () => within(screen.getByLabelText("大会")).getAllByRole("option").map(x => x.textContent);
  expect(options()).toEqual(["選択してください", "2026-08-08｜別大会", "2026-09-13｜テスト大会"]);
  expect(screen.queryByRole("heading", { name: "採用ベイ登録" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("大会"), { target: { value: "tournament-2" } });
  expect(onSelectTournament).toHaveBeenCalledExactlyOnceWith("tournament-2");
  rerender(renderSelection(other));
  expect(options()).toEqual(["2026-08-08｜別大会", "2026-09-13｜テスト大会"]);
  expect(screen.getByLabelText("大会")).toHaveValue("tournament-2");
  expect(onSaveTournament).not.toHaveBeenCalled();
});

it("保存データは対象の3ベイだけを整列し、他選手の原本と入力を変更しない", () => {
  const tournament = tournamentRecord();
  const original = structuredClone(tournament);
  const oldOther = tournament["bey-entries"]["player-b"];
  const originalParts = tournament["bey-entries"]["player-a"];
  const beys = originalParts.map(bey => ({ parts: [...bey.parts].reverse() }));
  const entered = structuredClone(beys);
  const isComplete = createBeyAssemblyChecker(partsData.parts).isComplete;

  const saved = prepareBeyTournamentSubmission(tournament, "player-a", beys, partsData, isComplete);
  expect(saved["bey-entries"]["player-a"]).toEqual(originalParts);
  expect(saved["bey-entries"]["player-a"]).not.toBe(originalParts);
  expect(saved["bey-entries"]["player-b"]).toBe(oldOther);
  expect(tournament).toEqual(original);
  expect(beys).toEqual(entered);

  beys[1] = { parts: ["Bl-b"] };
  expect(() => prepareBeyTournamentSubmission(tournament, "player-a", beys, partsData, isComplete))
    .toThrow("ベイ2はブレード・ラチェット・ビットの構成を完成させてください。");
  expect(tournament).toEqual(original);
});
