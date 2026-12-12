import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it.each([["一時保存", false], ["公開", true]] as const)("%sで編集中のパーツ情報を渡す", async (label, shouldPublish) => {
    const onSaveDraft = vi.fn(async () => {});
    render(<PartsView integrated partsData={partsData} isDirty={false} isBusy={false}
      usedPartIds={new Set()} onSaveDraft={onSaveDraft} />);
    fireEvent.change(screen.getByDisplayValue("旧名称"), { target: { value: "新名称" } });
    fireEvent.click(screen.getByRole("button", { name: label }));
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledWith(
      expect.objectContaining({ parts: [expect.objectContaining({ name: "新名称" })] }), shouldPublish));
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
