import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MatchEntryWorkflowPanels } from "../MatchEntryWorkflowPanels";

it("総当たり順位の確認ボタンと確定済み表示を分け、既存の操作可否を維持する", () => {
  const summary = { label: "総当たり" as const, completed: 1, total: 1, isFinalized: false };
  const trigger = createRef<HTMLButtonElement>();
  const preliminary = vi.fn(), finalize = vi.fn();
  const props = { preliminaryTriggerRef: trigger, onConfirmPreliminary: preliminary, onFinalize: finalize };
  const { rerender } = render(<MatchEntryWorkflowPanels {...props} preliminary={summary} isTournamentFinalized={false} actionsDisabled />);
  const preliminaryButton = screen.getByRole("button", { name: "総当たり順位を確認・確定" });
  expect(preliminaryButton).toBeDisabled();
  expect(trigger.current).toBe(preliminaryButton);
  expect(screen.getByText("1/1試合")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "大会を確定してレートを更新" })).not.toBeInTheDocument();
  rerender(<MatchEntryWorkflowPanels {...props} preliminary={summary} isTournamentFinalized={false} actionsDisabled={false} />);
  fireEvent.click(preliminaryButton);
  expect(preliminary).toHaveBeenCalledTimes(1);
  const confirmed = { ...summary, isFinalized: true, standings: <div>合成の順位表</div> };
  rerender(<MatchEntryWorkflowPanels {...props} preliminary={confirmed} finalPlacementLabel="1位 青 / 2位 赤"
    isTournamentFinalized={false} actionsDisabled={false} />);
  expect(screen.getByText("合成の順位表")).toBeInTheDocument();
  expect(trigger.current).toBeNull();
  expect(screen.getByText("順位確定済み")).toBeInTheDocument();
  expect(screen.getByText("1位 青 / 2位 赤")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "大会を確定してレートを更新" }));
  expect(finalize).toHaveBeenCalledTimes(1);
  rerender(<MatchEntryWorkflowPanels {...props} preliminary={confirmed} isTournamentFinalized actionsDisabled={false} />);
  expect(screen.getByText("この大会は確定済みです。")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "大会を確定してレートを更新" })).not.toBeInTheDocument();
});
