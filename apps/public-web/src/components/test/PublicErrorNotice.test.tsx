import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PublicErrorNotice } from "../PublicErrorNotice";

it("直前の公開データを表示するエラーには再試行操作を追加しない", () => {
  render(<PublicErrorNotice message="接続できませんでした" />);
  expect(screen.getByRole("alert")).toHaveTextContent("接続できませんでした");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("実行中は同じ再試行ボタンを無効にし、操作を再送しない", () => {
  const onClick = vi.fn();
  const retry = { label: "読み込みを再試行", onClick };
  const { rerender } = render(<PublicErrorNotice message="接続できませんでした" retry={retry} />);
  const button = screen.getByRole("button", { name: retry.label });
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledTimes(1);
  rerender(<PublicErrorNotice message="接続できませんでした"
    retry={{ ...retry, disabled: true, label: "読み込んでいます" }} />);
  expect(screen.getByRole("button", { name: "読み込んでいます" })).toBe(button);
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledTimes(1);
  expect(screen.getAllByRole("alert")).toHaveLength(1);
});
