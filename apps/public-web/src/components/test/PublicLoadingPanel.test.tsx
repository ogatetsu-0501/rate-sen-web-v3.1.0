import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PublicLoadingPanel } from "../PublicLoadingPanel";

describe("公開画面の読込表示", () => {
  it("読込メッセージの更新を、同じ通知領域に表示する", () => {
    const { rerender } = render(<PublicLoadingPanel message="統計を準備しています…" />);
    const panel = screen.getByRole("status");
    expect(panel).toHaveClass("data-panel", "loading-state");
    expect(panel).toHaveTextContent("統計を準備しています…");

    rerender(<PublicLoadingPanel message="統計を読み込んでいます…" />);
    expect(screen.getByRole("status")).toBe(panel);
    expect(panel).toHaveTextContent("統計を読み込んでいます…");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
