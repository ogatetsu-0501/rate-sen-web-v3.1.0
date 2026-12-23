import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { WorkspaceFormError } from "../WorkspaceFormError";

it("空なら通知せず、エラーを表示して修正後に消す", () => {
  const { rerender } = render(<WorkspaceFormError message="" />);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  rerender(<WorkspaceFormError message="入力内容を確認してください。" />);
  expect(screen.getByRole("alert")).toHaveTextContent("入力内容を確認してください。");
  expect(screen.getByRole("alert")).toHaveClass("form-error");
  rerender(<WorkspaceFormError message="" />);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
