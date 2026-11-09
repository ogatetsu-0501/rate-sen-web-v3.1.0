import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import type { PartsData } from "@shared/types";
import { BattleAnalysisView } from "../BattleAnalysisView";

vi.mock("../battleAnalysisStore", () => ({
  loadBattleAnalysisBatches: vi.fn(async () => []),
  submitBattleAnalysisBatch: vi.fn(async () => {}),
}));

const parts: PartsData = {
  version: 1,
  "updated-at": "",
  categories: [
    { "type-id": "Bl", name: "ブレード", "sort-order": 1, enabled: true },
    { "type-id": "Ra", name: "ラチェット", "sort-order": 2, enabled: true },
    { "type-id": "Bi", name: "ビット", "sort-order": 3, enabled: true },
    { "type-id": "RaBl", name: "ラチェット一体型ブレード", "sort-order": 4, enabled: true },
  ],
  parts: [
    { "part-id": "Bl-A", "type-id": "Bl", "part-name-id": "A", name: "ブレードA", enabled: true },
    { "part-id": "Ra-A", "type-id": "Ra", "part-name-id": "A", name: "ラチェットA", enabled: true },
    { "part-id": "Bi-A", "type-id": "Bi", "part-name-id": "A", name: "ビットA", enabled: true },
    { "part-id": "RaBl-A", "type-id": "RaBl", "part-name-id": "A", name: "グローリーワルキューレ", enabled: true },
    { "part-id": "Bi-LR", "type-id": "Bi", "part-name-id": "LR", name: "LR(ローラッシュ)", enabled: true },
  ],
};

describe("BattleAnalysisView", () => {
  it("未ログインでは入力・送信を表示せず、ログインへ誘導する", () => {
    const onOpenLogin = vi.fn();
    render(<BattleAnalysisView user={null} parts={parts} onOpenLogin={onOpenLogin} />);
    expect(screen.getByRole("button", { name: "ログインへ" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "左ベイのスピンフィニッシュ" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ログインへ" }));
    expect(onOpenLogin).toHaveBeenCalledTimes(1);
  });

  it("左右に4種類の決まり手を表示し、50件未満では送信できない", () => {
    const user = { uid: "battle-analysis-test-user" } as User;
    localStorage.removeItem("beyrate-battle-analysis-draft-v1:" + user.uid);
    render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
    expect(screen.getByRole("button", { name: "左ベイのスピンフィニッシュ" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "右ベイのスピンフィニッシュ" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "左ベイのエクストリームフィニッシュ" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "0件をサーバーへ送信" })).toBeDisabled();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });
  it("名前で候補を絞り込み、グローリーワルキューレ＋通常ビットLRで結果を入力できる", () => {
    const user = { uid: "battle-analysis-search-test-user" } as User;
    localStorage.removeItem("beyrate-battle-analysis-draft-v1:" + user.uid);
    render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);

    // datalist付きの入力欄は、アクセシビリティ上はtextboxではなくcomboboxです。
    const leftInput = screen.getByRole("combobox", { name: "左ベイのパーツ名" });
    const rightInput = screen.getByRole("combobox", { name: "右ベイのパーツ名" });
    const addLeft = screen.getAllByRole("button", { name: "パーツを追加" })[0];
    const addRight = screen.getAllByRole("button", { name: "パーツを追加" }).at(-1);

    for (const name of ["ブレードA", "ラチェットA", "ビットA"]) {
      fireEvent.change(leftInput, { target: { value: name } });
      fireEvent.click(addLeft);
    }
    for (const name of ["グローリーワルキューレ", "LR(ローラッシュ)"]) {
      fireEvent.change(rightInput, { target: { value: name } });
      if (addRight) {
        fireEvent.click(addRight);
      }
    }

    const rightSpin = screen.getByRole("button", { name: "右ベイのスピンフィニッシュ" });
    expect(rightSpin).toBeEnabled();
    fireEvent.click(rightSpin);
    expect(screen.getByText("1 / 50 件")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1件をサーバーへ送信" })).toBeDisabled();
  });

});
