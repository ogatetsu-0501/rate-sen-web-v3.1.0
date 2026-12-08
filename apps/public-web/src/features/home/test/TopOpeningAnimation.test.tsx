import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TopOpeningAnimation } from "../TopOpeningAnimation";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("動きを減らす設定では読み込み表示を残さず、ページ操作をロックしない", () => {
  const matchMedia = vi.fn(() => ({ matches: true }));
  vi.stubGlobal("matchMedia", matchMedia);
  render(<TopOpeningAnimation />);
  expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
  expect(screen.queryByText("NOW LOADING...")).not.toBeInTheDocument();
  expect(document.body).not.toHaveClass("top-opening-active");
});
