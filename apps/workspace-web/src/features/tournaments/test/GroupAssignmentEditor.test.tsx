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
  fireEvent.change(empty, { target: { value: "01" } });
  expect(onAssign).not.toHaveBeenCalled();
  fireEvent.change(empty, { target: { value: "02" } });
  expect(onAssign).toHaveBeenCalledWith("A", 1, "02");
  fireEvent.change(current, { target: { value: "" } });
  expect(onAssign).toHaveBeenLastCalledWith("A", 0, "");
});

it("別リーグへ配置を移しても、毎回同じ枠の候補と参加者の表示順を保つ", () => {
  const onAssign = vi.fn();
  const participantIds = ["02", "01", "03"];
  const view = (assignments: { A: string[]; B: string[] }) => (
    <GroupAssignmentEditor leagueCount={2} assignments={assignments} participantIds={participantIds}
      players={[]} description="合成配置" actionLabel="振り分け" onDraw={vi.fn()} onAssign={onAssign} />
  );
  const { rerender } = render(view({ A: ["01", ""], B: ["03"] }));
  let [a, empty, b] = screen.getAllByRole("combobox");
  const option = (slot: HTMLElement, name: string) => within(slot).getByRole("option", { name });
  expect(within(empty).getAllByRole("option").map(node => node.textContent)).toEqual(["未配置", "02", "01", "03"]);
  expect(option(a, "01")).toBeEnabled();
  expect(option(a, "03")).toBeDisabled();
  expect(option(empty, "03")).toBeDisabled();
  expect(option(b, "03")).toBeEnabled();

  rerender(view({ A: ["02", ""], B: ["01"] }));
  [a, empty, b] = screen.getAllByRole("combobox");
  expect(option(a, "02")).toBeEnabled();
  expect(option(empty, "02")).toBeDisabled();
  expect(option(empty, "01")).toBeDisabled();
  expect(option(empty, "03")).toBeEnabled();
  expect(option(b, "01")).toBeEnabled();
  fireEvent.change(empty, { target: { value: "03" } });
  expect(onAssign).toHaveBeenCalledWith("A", 1, "03");
});
