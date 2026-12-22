import { workspaceTournament } from "@workspace/test/fixtures/workspaceTournament";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TournamentRecord } from "@shared/types";
import { TournamentTransferGuide } from "../TournamentTransferGuide";
import { tournamentPlayer } from "./fixtures/tournamentPlayer";

function tournament(): TournamentRecord {
  return workspaceTournament({
    "tournament-id": "t",
    "tournament-name": "test",
    "held-on": "2026-10-13",
    "participant-ids": ["a1", "a2", "a3", "a4", "a5", "b1", "b2", "b3", "b4"],
    "tournament-format": "league-and-tournament",
    "tournament-seed-player-ids": [],
    "preliminary-league-count": 2,
    "preliminary-match-count": 4,
    "preliminary-match-counts-by-league-size": { "size-5": 4, "size-4": 3 },
    "preliminary-groups": { A: ["a1", "a2", "a3", "a4", "a5"], B: ["b1", "b2", "b3", "b4"] },
    "confirmed-preliminary-rankings": {
      A: ["a1", "a2", "a3", "a4", "a5"],
      B: ["b1", "b2", "b3", "b4"],
    },
    "preliminary-finalized-at": "2026-10-13T01:00:00Z",
  });
}

describe("TournamentTransferGuide", () => {
  it("2リーグ通常の8人用紙へ転記する位置と進出元を表示する", () => {
    const players = [
      tournamentPlayer("a1", "A1選手"), tournamentPlayer("a2", "A2選手"), tournamentPlayer("a3", "A3選手"),
      tournamentPlayer("a4", "A4選手"), tournamentPlayer("a5", "A5選手"), tournamentPlayer("b1", "B1選手"),
      tournamentPlayer("b2", "B2選手"), tournamentPlayer("b3", "B3選手"), tournamentPlayer("b4", "B4選手"),
    ];
    render(<TournamentTransferGuide tournament={tournament()} players={players} />);

    expect(screen.getByText("決勝トーナメントへの転記")).toBeInTheDocument();
    expect(screen.getByText(/左上外/)).toBeInTheDocument();
    expect(screen.getByText(/B3 → b3｜B3選手/)).toBeInTheDocument();
    expect(screen.getByText(/A5 → a5｜A5選手/)).toBeInTheDocument();
  });

  it("レート優先トーナメントは32人用紙の番号と保存済みの空き枠を転記する", () => {
    const slots = ["s1", null, null, null, ...Array.from({ length: 28 }, (_, index) => `p${index + 1}`)];
    const record = {
      ...tournament(),
      "tournament-format": "tournament-only" as const,
      "tournament-seed-slots": slots,
      "participant-ids": slots.filter((id): id is string => id !== null),
    };
    render(<TournamentTransferGuide tournament={record} players={[tournamentPlayer("s1", "高レート選手"), tournamentPlayer("p28", "最終枠選手")]} />);
    expect(screen.getByText(/帳票出力の32人用紙/)).toBeInTheDocument();
    expect(screen.getByText("1枠").parentElement).toHaveTextContent("s1｜高レート選手");
    expect(screen.getByText("2枠").parentElement).toHaveTextContent("BYE");
    expect(screen.getByText("3枠").parentElement).toHaveTextContent("BYE");
    expect(screen.getByText("4枠").parentElement).toHaveTextContent("BYE");
    expect(screen.getByText("32枠").parentElement).toHaveTextContent("p28｜最終枠選手");
  });

  it("固定BYE・未確定・確定済みの欠員を区別する", () => {
    const pending: TournamentRecord = {
      ...tournament(),
      "preliminary-league-count": 1,
      "preliminary-finalized-at": "",
      "confirmed-preliminary-rankings": {},
    };
    const { rerender } = render(<TournamentTransferGuide tournament={pending} players={[]} />);
    expect(screen.getAllByText(/BYE → BYE/)).toHaveLength(4);
    expect(screen.getByText(/A1 → 予選順位確定後/)).toBeInTheDocument();

    rerender(<TournamentTransferGuide tournament={{
      ...pending,
      "preliminary-finalized-at": "2026-10-13T01:00:00Z",
      "confirmed-preliminary-rankings": { A: ["a1"] },
    }} players={[tournamentPlayer("a1", "合成選手A1")]} />);
    expect(screen.getByText(/A1 → a1｜合成選手A1/)).toBeInTheDocument();
    expect(screen.getByText(/A4 → BYE/)).toBeInTheDocument();
    expect(screen.getAllByText(/BYE → BYE/)).toHaveLength(4);
  });
});

it("関係ない画面更新で同じ名簿を見直さず、確定配置と選手名の更新には追従する", () => {
  const readId = vi.fn();
  const original = tournament();
  const roster = ["a1", "a2", ...Array.from({ length: 198 }, (_, i) => `p${i + 1}`)].map(id =>
    Object.defineProperty(tournamentPlayer(id, `合成選手${id}`), "management-id", {
      get: () => { readId(id); return id; }, enumerable: true,
    }),
  );
  const view = (name: string, record = original, players = roster) => (
    <div>
      <span>{name}</span>
      <TournamentTransferGuide tournament={record} players={players} />
    </div>
  );
  const { rerender } = render(view("大会名の編集中"));
  expect(screen.getByText(/A1 → a1｜合成選手a1/)).toBeInTheDocument();
  expect(readId.mock.calls.length).toBeGreaterThanOrEqual(200);
  readId.mockClear();
  for (const name of ["大会名A", "大会名AB", "大会名ABC"]) rerender(view(name));
  expect(readId).not.toHaveBeenCalled();

  rerender(view("大会名ABC", {
    ...original, "confirmed-preliminary-rankings": { A: ["a2", "a1"], B: ["b1", "b2", "b3"] },
  }));
  expect(screen.getByText(/A1 → a2｜合成選手a2/)).toBeInTheDocument();

  rerender(view("大会名ABC", original, [tournamentPlayer("a1", "更新後の合成選手a1"), ...roster.slice(1)]));
  expect(screen.getByText(/A1 → a1｜更新後の合成選手a1/)).toBeInTheDocument();
});
