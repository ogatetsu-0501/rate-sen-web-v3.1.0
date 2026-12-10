import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NoticesView } from "../NoticesView";
import type { NoticeDraftInput } from "../types";

// 新規記事の一時保存から公開まで、同一IDと最新入力を保持します。
describe("お知らせの保存・公開", () => {
  afterEach(cleanup);

  it("一時保存後も入力を保持し、編集した内容を同じIDで公開する", async () => {
    const onSave = vi.fn(async (_input: NoticeDraftInput, _shouldPublish?: boolean) => {});
    render(<NoticesView integrated notices={[]} isBusy={false} onSave={onSave} onDelete={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("掲載日"), { target: { value: "2026-12-04" } });
    fireEvent.change(screen.getByRole("textbox", { name: "お知らせ本文" }), { target: { value: "初稿" } });
    fireEvent.click(screen.getByRole("button", { name: "一時保存" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ "notice-id": expect.stringMatching(/^notice-/), title: "初稿" }), false));
    const [firstInput] = onSave.mock.calls[0];
    await waitFor(() => expect(screen.getByRole("button", { name: "修正" })).toHaveAttribute("aria-pressed", "true"));
    fireEvent.change(screen.getByRole("textbox", { name: "お知らせ本文" }), { target: { value: "修正版" } });
    fireEvent.click(screen.getByRole("button", { name: "公開" }));
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ "notice-id": firstInput["notice-id"], title: "修正版" }), true));
  });

  it("入力不足では公開処理を開始しない", () => {
    const onSave = vi.fn();
    render(<NoticesView integrated notices={[]} isBusy={false} onSave={onSave} onDelete={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "公開" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("旧Hostingでは新規と編集で保存ボタンを区別する", () => {
    const notices = [{ "notice-id": "fixture", "published-on": "2026-12-04", title: "合成のお知らせ", url: "", "created-at": "", "updated-at": "" }];
    render(<NoticesView notices={notices} isBusy={false} onSave={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByRole("button", { name: "お知らせを追加" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /合成のお知らせ/ }));
    expect(screen.getByRole("button", { name: "変更を保存" })).toBeInTheDocument();
  });
});
