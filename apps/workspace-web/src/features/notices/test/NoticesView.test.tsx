import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("案内リンクの前後の空白だけを除き、クエリと見出し位置を公開用入力に残す", async () => {
    const onSave = vi.fn(async (_input: NoticeDraftInput, _shouldPublish?: boolean) => {});
    const url = "https://fixture.invalid/events/guide?category=league&day=sunday#entry";
    render(<NoticesView integrated notices={[]} isBusy={false} onSave={onSave} onDelete={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("掲載日"), { target: { value: "2026-12-06" } });
    fireEvent.change(screen.getByRole("textbox", { name: "お知らせ本文" }), { target: { value: "大会のご案内" } });
    fireEvent.change(screen.getByLabelText("リンク（任意）"), { target: { value: " " + url + " " } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "公開" })));
    expect(onSave).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      "published-on": "2026-12-06", title: "大会のご案内", url,
    }), true);
  });

  it("入力不足では公開処理を開始しない", () => {
    const onSave = vi.fn();
    render(<NoticesView integrated notices={[]} isBusy={false} onSave={onSave} onDelete={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "公開" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it.each(["一時保存", "公開"])("%sで不備のある欄にフォーカスを戻し、修正中の入力を保つ", label => {
    const onSave = vi.fn();
    render(<NoticesView integrated notices={[]} isBusy={false} onSave={onSave} onDelete={vi.fn()} />);
    const date = screen.getByLabelText("掲載日");
    const title = screen.getByRole("textbox", { name: "お知らせ本文" });
    const url = screen.getByLabelText("リンク（任意）");
    const submit = screen.getByRole("button", { name: label });
    submit.focus();
    fireEvent.click(submit);
    expect(date).toHaveFocus();
    fireEvent.change(date, { target: { value: "2026-12-04" } });
    fireEvent.change(title, { target: { value: "　 " } });
    submit.focus();
    fireEvent.click(submit);
    expect(title).toHaveFocus();
    fireEvent.change(title, { target: { value: "修正中の本文" } });
    fireEvent.change(url, { target: { value: "リンク未完成" } });
    submit.focus();
    fireEvent.click(submit);
    expect(url).toHaveFocus();
    expect(title).toHaveValue("修正中の本文");
    expect(date).toHaveValue("2026-12-04");
    expect(onSave).not.toHaveBeenCalled();
  });

  it.each(["本文", "リンク"] as const)("上限超過の%sでは公開だけを止め、一時保存して修正できる", async field => {
    const onSave = vi.fn(async (_input: NoticeDraftInput, _shouldPublish?: boolean) => {});
    const prefix = "https://fixture.invalid/";
    const maxLink = prefix + "a".repeat(4000 - prefix.length);
    const maxTitle = "あ".repeat(20000);
    render(<NoticesView integrated notices={[]} isBusy={false} onSave={onSave} onDelete={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("掲載日"), { target: { value: "2024-02-29" } });
    const title = screen.getByRole("textbox", { name: "お知らせ本文" });
    const url = screen.getByLabelText("リンク（任意）");
    fireEvent.change(title, { target: { value: field === "本文" ? maxTitle + "あ" : maxTitle } });
    fireEvent.change(url, { target: { value: field === "リンク" ? maxLink + "a" : maxLink } });
    const publish = screen.getByRole("button", { name: "公開" });
    fireEvent.click(publish);
    expect(field === "本文" ? title : url).toHaveFocus();
    expect(onSave.mock.calls.length).toBe(0);
    expect(screen.getByRole("alert")).toHaveTextContent("本文は20,000文字以内、リンクは4,000文字以内");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "一時保存" })));
    expect(onSave.mock.calls.length).toBe(1);
    expect(onSave.mock.calls[0]?.[1]).toBe(false);
    const initialId = onSave.mock.calls[0]?.[0]["notice-id"];
    fireEvent.change(title, { target: { value: " " + maxTitle + " " } });
    fireEvent.change(url, { target: { value: maxLink } });
    await act(async () => fireEvent.click(publish));
    expect(onSave.mock.calls.length).toBe(2);
    expect(onSave.mock.calls[1]?.[1]).toBe(true);
    expect(onSave.mock.calls[1]?.[0]["notice-id"]).toBe(initialId);
    expect(onSave.mock.calls[1]?.[0].title.length).toBe(20000);
    expect(onSave.mock.calls[1]?.[0].url.length).toBe(4000);
  });

  it("旧Hostingでは新規と編集で保存ボタンを区別する", () => {
    const notices = [{ "notice-id": "fixture", "published-on": "2026-12-04", title: "合成のお知らせ", url: "", "created-at": "", "updated-at": "" }];
    render(<NoticesView notices={notices} isBusy={false} onSave={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByRole("button", { name: "お知らせを追加" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /合成のお知らせ/ }));
    expect(screen.getByRole("button", { name: "変更を保存" })).toBeInTheDocument();
  });
});

describe("お知らせフォームの遅い保存応答", () => {
  const notices = ["A", "B"].map(title => ({
    "notice-id": "fixture-" + title, "published-on": "2026-12-04", title: "テスト記事" + title, url: "", "created-at": "", "updated-at": "",
  }));
  function pending() {
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
    return { promise, resolve, reject };
  }
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("書きかけの新しい本文を前回の一時保存応答で上書きしない", async () => {
    const save = pending();
    const onSave = vi.fn(() => save.promise);
    render(<NoticesView integrated notices={[]} isBusy={false} onSave={onSave} onDelete={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("掲載日"), { target: { value: "2026-12-04" } });
    fireEvent.change(screen.getByRole("textbox", { name: "お知らせ本文" }), { target: { value: "最初の入力" } });
    fireEvent.click(screen.getByRole("button", { name: "一時保存" }));
    fireEvent.change(screen.getByRole("textbox", { name: "お知らせ本文" }), { target: { value: "次の入力" } });
    await act(async () => { save.resolve(); });
    expect(screen.getByRole("textbox", { name: "お知らせ本文" })).toHaveValue("次の入力");
  });

  it.each(["success", "failure"] as const)("先に選んでいた記事の削除 %s で、別の記事の編集画面を変えない", async status => {
    const remove = pending();
    const onDelete = vi.fn(() => remove.promise);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<NoticesView integrated notices={notices} isBusy={false} onSave={vi.fn()} onDelete={onDelete} />);
    fireEvent.click(screen.getByRole("button", { name: "修正" }));
    fireEvent.click(screen.getByRole("button", { name: /テスト記事A/ }));
    fireEvent.click(screen.getByRole("button", { name: "削除" }));
    fireEvent.click(screen.getByRole("button", { name: /テスト記事B/ }));
    await act(async () => {
      if (status === "failure") remove.reject(new Error("テスト記事Aの失敗"));
      else remove.resolve();
    });
    expect(onDelete).toHaveBeenCalledExactlyOnceWith("fixture-A");
    expect(screen.getByRole("textbox", { name: "お知らせ本文" })).toHaveValue("テスト記事B");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

it("空の理由でお知らせの一時保存に失敗しても、同じ新規IDと本文でやり直せる", async () => {
  const onSave = vi.fn(async (_input: NoticeDraftInput, _shouldPublish?: boolean) => {})
    .mockRejectedValueOnce(new Error());
  render(<NoticesView integrated notices={[]} isBusy={false} onSave={onSave} onDelete={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("掲載日"), { target: { value: "2026-12-04" } });
  const title = screen.getByRole("textbox", { name: "お知らせ本文" });
  fireEvent.change(title, { target: { value: "合成のお知らせ本文" } });
  const saveButton = screen.getByRole("button", { name: "一時保存" });
  fireEvent.click(saveButton);
  expect(await screen.findByRole("alert")).toHaveTextContent("お知らせを保存できませんでした。");
  expect(title).toHaveValue("合成のお知らせ本文");

  await act(async () => fireEvent.click(saveButton));
  expect(onSave).toHaveBeenCalledTimes(2);
  expect(onSave.mock.calls[1]).toEqual(onSave.mock.calls[0]);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it.each(["修正", "元の記事"])("%sを再選択しても未保存の編集を破棄しない", label => {
  const notice = { "notice-id": "n1", "published-on": "2026-12-04", title: "元の記事", url: "", "updated-at": "", "created-at": "" };
  const onSave = vi.fn();
  render(<NoticesView integrated notices={[notice]} isBusy={false} onSave={onSave} onDelete={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "修正" }));
  fireEvent.click(screen.getByRole("button", { name: /元の記事/ }));
  fireEvent.change(screen.getByLabelText("お知らせ本文"), { target: { value: "編集途中" } });
  fireEvent.click(screen.getByRole("button", { name: new RegExp(label) }));
  expect(screen.getByLabelText("お知らせ本文")).toHaveValue("編集途中");
  expect(onSave).not.toHaveBeenCalled();
});
