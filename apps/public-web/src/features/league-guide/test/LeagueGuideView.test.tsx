import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LeagueGuideView } from "../LeagueGuideView";

describe("LeagueGuideView", () => {
  it("大会形式の表を共通の横スクロール領域の直下に置く", () => {
    render(<LeagueGuideView />);

    const table = screen.getByRole("table");
    expect(table.parentElement).toHaveClass("table-scroll");
    expect(screen.getByRole("columnheader", { name: "使用トーナメント表" })).toBeInTheDocument();
  });

  it("人数表記・BYE・抽選ルール・実トーナメント表サンプルを表示する", () => {
    render(<LeagueGuideView />);

    expect(screen.getByText("リーグ分け早見表")).toBeInTheDocument();
    expect(screen.getByText("A8人")).toBeInTheDocument();
    expect(screen.getByText("1リーグ8人は各自7試合")).toBeInTheDocument();
    expect(screen.getByText(/複数リーグに8人の枠がある場合は従来どおり各自6試合/)).toBeInTheDocument();
    expect(screen.getByText("12〜15人はBYE（不戦勝）あり")).toBeInTheDocument();
    expect(screen.getByText("リーグ境界の2人はレート差に関係なく抽選")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "8人トーナメント表" }));
    expect(screen.getByLabelText("8人トーナメント表の配置サンプル")).toBeInTheDocument();
    expect(screen.getByText("B3")).toBeInTheDocument();
  });
});
