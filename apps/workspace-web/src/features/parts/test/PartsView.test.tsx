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
    fireEvent.click(screen.getByRole("button", { name: label, exact: true }));
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledWith(
      expect.objectContaining({ parts: [expect.objectContaining({ name: "新名称" })] }), shouldPublish));
  });
});
