import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PublicFormError } from "../PublicFormError";

afterEach(cleanup);

it("表示するエラーだけを元の見た目と読み上げで示す", () => {
  const view = render(<PublicFormError message="" />);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  view.rerender(<PublicFormError message="対象を選んでください。" />);
  expect(screen.getByRole("alert")).toHaveTextContent("対象を選んでください。");
  expect(screen.getByRole("alert")).toHaveClass("form-error");
  expect(screen.getByRole("alert").tagName).toBe("P");

  view.rerender(<PublicFormError message="" />);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
