import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TopOpeningAnimation } from "../TopOpeningAnimation";
import { useTopOpeningAnimation } from "../useTopOpeningAnimation";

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

it("冒頭演出の描画要素が揃わないときはページをロックせずフレームも予約しない", () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
  const scheduleFrame = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(17);
  function IncompleteOpening() {
    useTopOpeningAnimation();
    return <main>公開ページ</main>;
  }
  render(<IncompleteOpening />);
  expect(screen.getByRole("main")).toHaveTextContent("公開ページ");
  expect(document.body).not.toHaveClass("top-opening-active");
  expect(scheduleFrame).not.toHaveBeenCalled();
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

it("画像が揃えば従来どおり演出を開始し、画面を離れたら残ったフレームを解放する", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  const scheduleFrame = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(17);
  const cancelFrame = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const { container, unmount } = render(<TopOpeningAnimation />);

  await act(async () => {});
  expect(container.querySelector(".top-opening")).toHaveClass("top-opening--ready");
  expect(scheduleFrame).toHaveBeenCalled();
  expect(document.body).toHaveClass("top-opening-active");

  unmount();
  expect(cancelFrame).toHaveBeenCalledWith(17);
  expect(document.body).not.toHaveClass("top-opening-active");
});

it("一部の画像だけでは開始せず、読み込み表示・演出・終了を順に切り替える", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
  const scheduleFrame = vi.spyOn(window, "requestAnimationFrame").mockReturnValue(17);
  const cancelFrame = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  const { container } = render(<TopOpeningAnimation />);
  const images = Array.from(container.querySelectorAll<HTMLImageElement>(".top-opening__crop-image"));
  expect(images.length).toBeGreaterThan(1);
  expect(screen.getByText("0%")).toBeInTheDocument();
  await act(async () => fireEvent.load(images[0]));
  expect(screen.getByText(Math.round(100 / images.length) + "%")).toBeInTheDocument();
  expect(container.querySelector(".top-opening")).not.toHaveClass("top-opening--ready");
  expect(scheduleFrame).not.toHaveBeenCalled();

  await act(async () => { for (const image of images.slice(1)) fireEvent.load(image); });
  expect(container.querySelector(".top-opening")).toHaveClass("top-opening--ready");
  expect(screen.getByText("100%")).toBeInTheDocument();
  expect(scheduleFrame).toHaveBeenCalledTimes(1);

  fireEvent.keyDown(window, { key: "Escape" });
  expect(container.querySelector(".top-opening")).not.toBeInTheDocument();
  expect(cancelFrame).toHaveBeenCalledWith(17);
  expect(document.body).not.toHaveClass("top-opening-active");
});
