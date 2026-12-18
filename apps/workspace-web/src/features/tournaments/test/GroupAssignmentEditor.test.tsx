import { cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { workspacePlayer } from "@workspace/test/fixtures/workspacePlayer";
import type { PlayerRecord } from "@shared/types";
import { GroupAssignmentEditor } from "../GroupAssignmentEditor";
import { useGroupParticipantOptions } from "../useGroupParticipantOptions";

type GroupAssignmentFixtureProps = Omit<ComponentProps<typeof GroupAssignmentEditor>, "participantOptions"> & {
  players: PlayerRecord[];
  participantIds: string[];
};

function GroupAssignmentFixture({ players, participantIds, ...props }: GroupAssignmentFixtureProps) {
  const options = useGroupParticipantOptions(players, participantIds, true);
  return <GroupAssignmentEditor {...props} participantOptions={options} />;
}

afterEach(cleanup);

it("配置済みの選手は他の枠では選べず、現在の枠と未配置の選手は選べる", () => {
  const onAssign = vi.fn();
  render(
    <GroupAssignmentFixture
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
    <GroupAssignmentFixture assignments={assignments} participantIds={participantIds}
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

it("説明の更新だけでは200人の名簿を読み直さず、選手名と参加順の更新には追従する", () => {
  const readId = vi.fn();
  const players = Array.from({ length: 200 }, (_, index) => {
    const id = String(index + 1);
    return Object.defineProperty(workspacePlayer(id, `合成選手${id}`), "management-id", {
      get: () => { readId(id); return id; }, enumerable: true,
    });
  });
  const assigned = { A: ["2", ""] };
  const initialParticipants = ["2", "1"];
  const onDraw = vi.fn();
  const onAssign = vi.fn();
  const view = (description: string, roster = players, participantIds = initialParticipants) => (
    <GroupAssignmentFixture assignments={assigned} participantIds={participantIds}
      players={roster} description={description} actionLabel="振り分け" onDraw={onDraw} onAssign={onAssign} />
  );
  const namesInFirstSlot = () => within(screen.getAllByRole("combobox")[0]).getAllByRole("option").map(option => option.textContent);
  const { rerender } = render(view("大会名の変更前"));
  expect(namesInFirstSlot()).toEqual(["未配置", "合成選手2", "合成選手1"]);
  expect(readId).toHaveBeenCalledTimes(200);
  readId.mockClear();
  for (const text of ["大会名A", "大会名AB", "大会名ABC"]) rerender(view(text));
  expect(readId).not.toHaveBeenCalled();

  rerender(view("大会名ABC", [workspacePlayer("1", "更新した合成選手1"), ...players.slice(1)], ["1", "2"]));
  expect(namesInFirstSlot()).toEqual(["未配置", "更新した合成選手1", "合成選手2"]);
  expect(screen.getAllByRole("combobox")[0]).toHaveValue("2");
});

it("予選はA・B・Cの表示を用い、読み上げではリーグと枠を区別する", () => {
  const onAssign = vi.fn();
  const make = (description: string) => (
    <GroupAssignmentFixture assignments={{ A: ["01"], B: [""], C: ["03"] }}
      participantIds={["01", "02", "03"]} players={[]} description={description}
      actionLabel="振り分け" onDraw={vi.fn()} onAssign={onAssign} />
  );
  render(<>{make("作成の説明")}{make("修正の説明")}</>);
  const groups = screen.getAllByRole("group", { name: "グループ配置" });
  expect(groups).toHaveLength(2);
  expect(groups[0]).toHaveAccessibleDescription("作成の説明");
  expect(groups[1]).toHaveAccessibleDescription("修正の説明");

  const first = within(groups[0]);
  expect(first.getAllByRole("heading").map(heading => heading.textContent)).toEqual(["A", "B", "C"]);
  const gradeSlot = first.getByRole("combobox", { name: "Aリーグ A枠" });
  const openSlot = first.getByRole("combobox", { name: "Bリーグ A枠" });
  expect(first.getByRole("combobox", { name: "Cリーグ A枠" })).toHaveValue("03");
  expect(within(groups[1]).getByRole("combobox", { name: "Bリーグ A枠" })).toHaveValue("");
  expect(gradeSlot).toHaveValue("01");
  expect(openSlot).toHaveValue("");
  expect(within(openSlot).getByRole("option", { name: "01" })).toBeDisabled();
  fireEvent.change(openSlot, { target: { value: "02" } });
  expect(onAssign).toHaveBeenCalledExactlyOnceWith("B", 0, "02");
});

it("非表示の配置欄では名簿を変換せず、表示したら選択したIDだけを順番に返す", () => {
  const readId = vi.fn(() => "known");
  const players = [
    Object.defineProperty(workspacePlayer("unused", "対象選手"), "management-id", { get: readId }),
    workspacePlayer("unselected", "未選択選手"),
  ];
  const ids = ["missing", "known"];
  const { result, rerender } = renderHook(
    ({ isVisible }) => useGroupParticipantOptions(players, ids, isVisible),
    { initialProps: { isVisible: false } },
  );
  expect(result.current).toEqual([]);
  expect(readId).not.toHaveBeenCalled();

  rerender({ isVisible: true });
  expect(result.current).toEqual([
    { id: "missing", name: "missing" },
    { id: "known", name: "対象選手" },
  ]);
  expect(readId).toHaveBeenCalledTimes(1);

  rerender({ isVisible: false });
  expect(result.current).toEqual([]);
  expect(readId).toHaveBeenCalledTimes(1);
});
