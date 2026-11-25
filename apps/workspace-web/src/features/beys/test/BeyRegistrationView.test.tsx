import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PartsData, PlayerRecord, TournamentRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { BeyRegistrationView } from "../BeyRegistrationView";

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
  return {
    "tournament-id": "tournament-1",
    "tournament-name": "テスト大会",
    "held-on": "2026-09-13",
    "participant-ids": ["player-a", "player-b"],
    "preliminary-league-count": 1,
    "preliminary-match-count": 1,
    "finals-advance-mode": "standard",
    "preliminary-groups": { A: ["player-a", "player-b"] },
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "",
    "placement-player-ids": [],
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
    "finalized-at": "",
    "created-at": "",
    "updated-at": "",
    revision: 1,
  };
}

function renderView(
  onSaveTournament = vi.fn(async () => {}),
  tournament = tournamentRecord(),
  onOpenResults = vi.fn(),
  integrated = false,
) {
  const bundle: TournamentBundle = {
    tournament,
    matches: [],
  };

  const result = render(
    <BeyRegistrationView
      players={players}
      tournaments={[bundle]}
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
});
