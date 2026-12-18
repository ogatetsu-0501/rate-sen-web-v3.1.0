import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PartsData } from "@shared/types";
import { PartsView } from "../PartsView";

// 本物のパーツマスターや公開APIは変更せず、編集中の入力を検証します。
const partsData: PartsData = {
  version: 1, "updated-at": "2026-12-04T00:00:00Z",
  categories: [{ "type-id": "Bl", name: "ブレード", "sort-order": 1, enabled: true }],
  parts: [{ "part-id": "Bl-1", "type-id": "Bl", "part-name-id": "1", name: "旧名称", enabled: true }],
};

describe("パーツ情報の保存・公開", () => {
  afterEach(cleanup);

  it("新しい種類とパーツの前後の空白を除き、内部の空白と自動採番を保って一時保存する", async () => {
    const onSaveDraft = vi.fn(async () => {});
    render(<PartsView integrated partsData={partsData} isDirty={false} isBusy={false}
      usedPartIds={new Set()} onSaveDraft={onSaveDraft} />);
    const newCategory = screen.getByRole<HTMLOptionElement>("option", { name: "＋ 新しい種類" });
    fireEvent.change(screen.getByLabelText("種類", { exact: true }), { target: { value: newCategory.value } });
    fireEvent.change(screen.getByLabelText("新しい種類"), { target: { value: " 合成 カテゴリ " } });
    fireEvent.change(screen.getByLabelText("種類ID"), { target: { value: " Test " } });
    fireEvent.change(screen.getByLabelText("パーツ名", { exact: true }), { target: { value: "　合成 パーツ  " } });
    fireEvent.click(screen.getByRole("button", { name: "パーツを下書きへ追加" }));
    expect(onSaveDraft).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "一時保存" })));
    expect(onSaveDraft).toHaveBeenCalledExactlyOnceWith({
      ...partsData,
      categories: [...partsData.categories, {
        "type-id": "Test", name: "合成 カテゴリ", "sort-order": 2, enabled: true, "next-part-number": 2,
      }],
      parts: [...partsData.parts, {
        "part-id": "Test-0001", "type-id": "Test", "part-name-id": "0001", name: "合成 パーツ", enabled: true,
      }],
    }, false);
  });

  it.each([["一時保存", false], ["公開", true]] as const)("%sで編集中のパーツ情報を渡す", async (label, shouldPublish) => {
    const onSaveDraft = vi.fn(async () => {});
    render(<PartsView integrated partsData={partsData} isDirty={false} isBusy={false}
      usedPartIds={new Set()} onSaveDraft={onSaveDraft} />);
    fireEvent.change(screen.getByDisplayValue("旧名称"), { target: { value: "新名称" } });
    fireEvent.click(screen.getByRole("button", { name: label }));
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledWith(
      expect.objectContaining({ parts: [expect.objectContaining({ name: "新名称" })] }), shouldPublish));
  });

  it.each(["一時保存", "公開"] as const)("%s完了前に未保存の追加変更を失わないよう変更操作を止める", async (label) => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    const onSaveDraft = vi.fn((_data: PartsData, _publish?: boolean) => pending);
    const input: PartsData = {
      ...partsData, categories: [...partsData.categories, { "type-id": "Bt", name: "ビット", "sort-order": 2, enabled: true }],
    };
    const usedPartIds = new Set<string>();
    const view = (data: PartsData, isBusy: boolean) => <PartsView integrated partsData={data}
      isDirty={false} isBusy={isBusy} usedPartIds={usedPartIds} onSaveDraft={onSaveDraft} />;
    const { rerender } = render(view(input, false));
    const name = screen.getByRole("textbox", { name: "パーツ名 Bl-1" }) as HTMLInputElement;
    fireEvent.change(name, { target: { value: "送信する名前" } });
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(onSaveDraft).toHaveBeenCalledOnce();
    const [sent, shouldPublish] = onSaveDraft.mock.calls[0];
    expect(sent.parts[0].name).toBe("送信する名前");
    expect(shouldPublish).toBe(label === "公開");
    rerender(view(input, true));
    // 実際の入力と同様、使用可能な場合だけ保存待ちの行を編集します。
    if (!name.disabled) fireEvent.change(name, { target: { value: "保存待ち中の追加入力" } });
    const valueWhileWaiting = name.value;
    const isDisabled = [
      screen.getByRole("button", { name: "ブレードを下へ移動" }),
      screen.getByRole("button", { name: "ビットを上へ移動" }),
      screen.getByRole("button", { name: "パーツを下書きへ追加" }),
      screen.getByRole("checkbox", { name: "有効 Bl-1" }),
      screen.getByRole("button", { name: "削除 Bl-1" }),
    ].map(control => (control as HTMLButtonElement | HTMLInputElement).disabled);
    await act(async () => finish());
    rerender(view({ ...sent, "updated-at": "2026-12-04T00:01:00Z" }, false));
    expect(name).toHaveValue(valueWhileWaiting);
    expect(isDisabled.every(Boolean)).toBe(true);
    expect(name).toBeEnabled();
    fireEvent.change(name, { target: { value: "次の編集" } });
    expect(name).toHaveValue("次の編集");
  });

  it.each(["一時保存", "公開"] as const)(
    "%sでは空欄を優先し、入力を直すと同じ種類の重複を表示する",
    (label) => {
      const onSaveDraft = vi.fn();
      const input: PartsData = {
        ...partsData,
        parts: [
          partsData.parts[0],
          { "part-id": "Bl-2", "type-id": "Bl", "part-name-id": "2", name: "2番目", enabled: true },
          { "part-id": "Bl-3", "type-id": "Bl", "part-name-id": "3", name: "3番目", enabled: false },
        ],
      };
      render(<PartsView integrated partsData={input} isDirty={false} isBusy={false}
        usedPartIds={new Set()} onSaveDraft={onSaveDraft} />);
      fireEvent.change(screen.getByRole("textbox", { name: "パーツ名 Bl-2" }), { target: { value: " 旧名称　" } });
      const third = screen.getByRole("textbox", { name: "パーツ名 Bl-3" });
      fireEvent.change(third, { target: { value: " 　" } });
      const save = screen.getByRole("button", { name: label });

      fireEvent.click(save);
      expect(screen.getByRole("alert")).toHaveTextContent("パーツ名を空欄にはできません。");
      expect(onSaveDraft).not.toHaveBeenCalled();

      fireEvent.change(third, { target: { value: "3番目" } });
      fireEvent.click(save);
      expect(screen.getByRole("alert")).toHaveTextContent("同じ種類に同じパーツ名を複数登録できません。");
      expect(onSaveDraft).not.toHaveBeenCalled();
    },
  );

  it.each([["一時保存", false], ["公開", true]] as const)(
    "%sでは別の種類の同名を許し、名前を整えたデータだけを渡す",
    async (label, shouldPublish) => {
      const onSaveDraft = vi.fn(async () => {});
      const input: PartsData = {
        ...partsData,
        categories: [
          ...partsData.categories,
          { "type-id": "Bt", name: "ビット", "sort-order": 2, enabled: true },
        ],
        parts: [
          partsData.parts[0],
          { "part-id": "Bt-1", "type-id": "Bt", "part-name-id": "1", name: "ビット名", enabled: false },
        ],
      };
      render(<PartsView integrated partsData={input} isDirty={false} isBusy={false}
        usedPartIds={new Set()} onSaveDraft={onSaveDraft} />);
      const name = screen.getByRole("textbox", { name: "パーツ名 Bt-1" });
      fireEvent.change(name, { target: { value: "　旧名称  " } });
      fireEvent.click(screen.getByRole("button", { name: label }));

      await waitFor(() => expect(onSaveDraft).toHaveBeenCalledExactlyOnceWith({
        ...input,
        parts: [input.parts[0], { ...input.parts[1], name: "旧名称" }],
      }, shouldPublish));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(name).toHaveValue("　旧名称  ");
      expect(input.parts[1].name).toBe("ビット名");
    },
  );
});

it("パーツの一時保存に理由なく失敗しても、入力した名前で保存し直せる", async () => {
  const onSaveDraft = vi.fn(async (_input: PartsData, _publish?: boolean) => {})
    .mockRejectedValueOnce(new Error(" "));
  render(<PartsView integrated partsData={partsData} isDirty={false} isBusy={false}
    usedPartIds={new Set()} onSaveDraft={onSaveDraft} />);
  fireEvent.change(screen.getByDisplayValue("旧名称"), { target: { value: "合成パーツの新名称" } });
  const button = screen.getByRole("button", { name: "一時保存" });
  fireEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("パーツ情報を保存できませんでした。");
  expect(screen.getByDisplayValue("合成パーツの新名称")).toBeInTheDocument();
  expect(button).toBeEnabled();

  await act(async () => fireEvent.click(button));
  expect(onSaveDraft).toHaveBeenCalledTimes(2);
  expect(onSaveDraft).toHaveBeenLastCalledWith(
    expect.objectContaining({ parts: [expect.objectContaining({ name: "合成パーツの新名称" })] }), false);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("旧画面で使用済みパーツを無効にすると、削除せず明示的なfalseを下書きへ渡す", async () => {
  const onSaveDraft = vi.fn(async (_input: PartsData, _publish?: boolean) => {});
  const input = structuredClone(partsData);
  render(<PartsView partsData={input} isDirty={false} isBusy={false}
    usedPartIds={new Set(["Bl-1"])} onSaveDraft={onSaveDraft} />);

  const remove = screen.getByRole("button", { name: "使用済み Bl-1" });
  expect(remove).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "有効 Bl-1" }));
  expect(screen.getByRole("checkbox", { name: "無効 Bl-1" })).not.toBeChecked();
  expect(remove).toBeDisabled();
  expect(onSaveDraft).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "変更を保存" })));

  expect(onSaveDraft).toHaveBeenCalledExactlyOnceWith({
    ...partsData,
    parts: [{ ...partsData.parts[0], enabled: false }],
  }, false);
  expect(input).toEqual(partsData);
});
