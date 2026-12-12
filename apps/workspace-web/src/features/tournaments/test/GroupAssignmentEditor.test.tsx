import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GroupAssignmentEditor } from "../GroupAssignmentEditor";

afterEach(cleanup);

it("配置済みの選手は他の枠では選べず、現在の枠と未配置の選手は選べる", () => {
  const onAssign = vi.fn();
  render(
    <GroupAssignmentEditor
      leagueCount={3}
      assignments={{ A: ["01", ""] }}
      participantIds={["01", "02"]}
      assignedPlayerIds={["01"]}
      players={[]}
      description="配置の説明"
      actionLabel="振り分け"
      onDraw={vi.fn()}
      onAssign={onAssign}
    />,
  );

  const [current, empty] = screen.getAllByRole("combobox");
  const option = (slot: HTMLElement, name: string) =>
    within(slot).getByRole<HTMLOptionElement>("option", { name });

  expect(option(current, "01").disabled).toBe(false);
  expect(option(current, "01").selected).toBe(true);
  expect(option(empty, "01").disabled).toBe(true);
  expect(option(empty, "02").disabled).toBe(false);
  fireEvent.change(empty, { target: { value: "02" } });
  expect(onAssign).toHaveBeenCalledWith("A", 1, "02");
});
