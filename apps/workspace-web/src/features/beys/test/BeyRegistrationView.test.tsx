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
    { "type-id": "blade", name: "ブレード", "sort-order": 1, enabled: true },
    { "type-id": "ratchet", name: "ラチェット", "sort-order": 2, enabled: true },
    { "type-id": "bit", name: "ビット", "sort-order": 3, enabled: true },
  ],
  parts: [
    { "part-id": "blade-a", "type-id": "blade", "part-name-id": "0001", name: "ブレードA", enabled: true },
    { "part-id": "ratchet-a", "type-id": "ratchet", "part-name-id": "0001", name: "ラチェットA", enabled: true },
    { "part-id": "bit-a", "type-id": "bit", "part-name-id": "0001", name: "ビットA", enabled: true },
  ],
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
        { parts: ["blade-a"] },
        { parts: ["ratchet-a"] },
        { parts: ["bit-a"] },
      ],
      "player-b": [
        { parts: ["blade-a"] },
        { parts: ["ratchet-a"] },
        { parts: ["bit-a"] },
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
      onSelectTournament={vi.fn()}
      onSaveTournament={onSaveTournament}
      onOpenResults={onOpenResults}
    />,
  );

  return { ...result, onSaveTournament, onOpenResults };
}

describe("BeyRegistrationView", () => {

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
    const { container } = renderView();

    const typeSelect = await screen.findByLabelText("ベイ1のパーツ種類") as HTMLSelectElement;
    const partInput = screen.getByLabelText("ベイ1のパーツ名");
    const dataList = container.querySelector("#parts-0");

    expect(typeSelect.value).toBe("all-parts");
    expect(dataList?.querySelectorAll("option")).toHaveLength(3);

    fireEvent.change(partInput, { target: { value: "ラチェットA" } });

    expect(typeSelect.value).toBe("ratchet");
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
