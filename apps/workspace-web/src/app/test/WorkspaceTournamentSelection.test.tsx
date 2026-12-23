import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import { workspaceScreens } from "@workspace/features/workspace-navigation/navigation";
import { workspaceTournament } from "@workspace/test/fixtures/workspaceTournament";
import { WorkspaceScreens } from "../WorkspaceScreens";

const views = vi.hoisted(() => ({
  matches: vi.fn((_props: object) => <span>試合枠</span>),
  beys: vi.fn((_props: object) => <span>ベイ枠</span>),
}));

vi.mock("@workspace/features/tournaments/TournamentsView", () => ({ TournamentsView: () => null }));
vi.mock("@workspace/features/beys/BeyRegistrationView", () => ({ BeyRegistrationView: views.beys }));
vi.mock("@workspace/features/matches/MatchEntryView", () => ({ MatchEntryView: views.matches }));

it("統合した大会画面では両欄が同じ選択候補を使い、詳細は現在の大会だけを受け取る", async () => {
  const first = { tournament: workspaceTournament({ "tournament-id": "first", "tournament-name": "後の日程", "held-on": "2026-12-11", "participant-ids": [] }), matches: [] };
  const second = { tournament: workspaceTournament({ "tournament-id": "second", "tournament-name": "前の日程", "held-on": "2026-12-02", "participant-ids": [] }), matches: [] };
  const tournaments = [first, second];
  const select = vi.fn();
  const view = (selectedTournamentId: string) => {
    const workspace = { data: { tournaments, players: [], notices: [] }, partsData: {}, selectedTournamentId,
      setSelectedTournamentId: select,
    } as unknown as ComponentProps<typeof WorkspaceScreens>["workspace"];
    return <WorkspaceScreens workspace={workspace} screens={workspaceScreens("tournaments", true, true, true)}
      currentUid="synthetic" isStaticWorkspace isSuperAdmin effectiveTournamentMode="edit"
      showTournamentPublication={false} openTournament={vi.fn()} openTournamentEditing={vi.fn()} />;
  };
  const { rerender } = render(view("second"));
  await screen.findByText("試合枠");
  await screen.findByText("ベイ枠");
  const lastMatch = () => views.matches.mock.lastCall?.[0] as Record<string, unknown>;
  const lastBey = () => views.beys.mock.lastCall?.[0] as Record<string, unknown>;
  expect(lastMatch().bundle).toBe(second);
  expect(lastBey().tournament).toBe(second.tournament);
  expect(lastBey()).not.toHaveProperty("bundle");
  expect(lastBey()).not.toHaveProperty("tournaments");
  expect(lastMatch()).not.toHaveProperty("tournaments");
  expect(lastBey().tournamentOptions).toBe(lastMatch().tournamentOptions);
  expect(lastMatch().tournamentOptions).toEqual([
    { id: "first", label: "2026-12-11｜後の日程" },
    { id: "second", label: "2026-12-02｜前の日程" },
  ]);
  const options = lastMatch().tournamentOptions;
  expect(lastBey().onSelectTournament).toBe(select);
  expect(lastMatch().onSelectTournament).toBe(select);

  rerender(view("first"));
  expect(lastMatch().bundle).toBe(first);
  expect(lastBey().tournament).toBe(first.tournament);
  expect(lastMatch().tournamentOptions).toBe(options);
  expect(lastBey().tournamentOptions).toBe(options);
  expect(select).not.toHaveBeenCalled();
});
