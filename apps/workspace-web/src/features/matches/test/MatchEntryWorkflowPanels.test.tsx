import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { workspaceTournament } from "@workspace/test/fixtures/workspaceTournament";
import { MatchEntryWorkflowPanels } from "../MatchEntryWorkflowPanels";

it("総当たり順位の確認ボタンと確定済み表示を分け、既存の操作可否を維持する", () => {
  const tournament = workspaceTournament({
    "tournament-id": "fixture", "tournament-name": "合成", "held-on": "2026-12-04",
    "participant-ids": ["a", "b"], "tournament-format": "league-only",
  });
  const progress = { tournamentFormat: "league-only" as const, hasPreliminary: true,
    preliminaryCount: 1, completedPreliminaryCount: 1, completedCount: 1,
    placements: ["a", "b"], canFinalizeTournament: false };
  const trigger = createRef<HTMLButtonElement>();
  const preliminary = vi.fn(), finalize = vi.fn();
  const props = { progress, preliminaryTriggerRef: trigger, nameForPlayer: (id: string) => id === "a" ? "青" : "赤",
    onConfirmPreliminary: preliminary, onFinalize: finalize };
  const { rerender } = render(<MatchEntryWorkflowPanels {...props} bundle={{ tournament, matches: [] }} actionsDisabled />);
  const preliminaryButton = screen.getByRole("button", { name: "総当たり順位を確認・確定" });
  expect(preliminaryButton).toBeDisabled();
  expect(trigger.current).toBe(preliminaryButton);
  expect(screen.getByText("1/1試合")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "大会を確定してレートを更新" })).not.toBeInTheDocument();
  rerender(<MatchEntryWorkflowPanels {...props} bundle={{ tournament, matches: [] }} actionsDisabled={false} />);
  fireEvent.click(preliminaryButton);
  expect(preliminary).toHaveBeenCalledTimes(1);
  const confirmed = { ...tournament, "preliminary-finalized-at": "2026-12-04T10:00:00Z" };
  rerender(<MatchEntryWorkflowPanels {...props} progress={{ ...progress, canFinalizeTournament: true }}
    bundle={{ tournament: confirmed, matches: [] }} actionsDisabled={false} />);
  expect(trigger.current).toBeNull();
  expect(screen.getByText("順位確定済み")).toBeInTheDocument();
  expect(screen.getByText("1位 青 / 2位 赤")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "大会を確定してレートを更新" }));
  expect(finalize).toHaveBeenCalledTimes(1);
  rerender(<MatchEntryWorkflowPanels {...props} bundle={{
    tournament: { ...confirmed, "finalized-at": "2026-12-04T11:00:00Z" }, matches: [],
  }} actionsDisabled={false} />);
  expect(screen.getByText("この大会は確定済みです。")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "大会を確定してレートを更新" })).not.toBeInTheDocument();
});
