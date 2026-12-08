import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TopOpeningAnimation } from "../TopOpeningAnimation";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("動きを減らす設定では読み込み表示を残さず、ページ操作をロックしない", () => {
  const matchMedia = vi.fn(() => ({ matches: true }));
  vi.stubGlobal("matchMedia", matchMedia);
  render(<TopOpeningAnimation />);
  expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
  expect(screen.queryByText("NOW LOADING...")).not.toBeInTheDocument();
  expect(document.body).not.toHaveClass("top-opening-active");
});

it("冒頭画像が読み込めなくても待機が上限に達するとページを操作できる", () => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);

  render(<TopOpeningAnimation />);
  expect(document.body).toHaveClass("top-opening-active");
  act(() => vi.advanceTimersByTime(3_999));
  expect(screen.getByText("NOW LOADING...")).toBeInTheDocument();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.queryByText("NOW LOADING...")).not.toBeInTheDocument();
  expect(document.body).not.toHaveClass("top-opening-active");
});

it("Escapeで冒頭演出の待機を閉じ、ページのロックを解除する", () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  render(<TopOpeningAnimation />);
  expect(document.body).toHaveClass("top-opening-active");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByText("NOW LOADING...")).not.toBeInTheDocument();
  expect(document.body).not.toHaveClass("top-opening-active");
});
