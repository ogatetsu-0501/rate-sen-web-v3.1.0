import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import type { PartsData } from "@shared/types";
import { BattleAnalysisView } from "../BattleAnalysisView";
import { loadBattleAnalysisBatches, submitBattleAnalysisBatch } from "../battleAnalysisStore";

vi.mock("../battleAnalysisStore", () => ({
  loadBattleAnalysisBatches: vi.fn(async () => ({ batches: [], "cached-at": null, "is-fresh": false })),
  readCachedBattleAnalysisBatches: vi.fn(async () => ({ batches: [], "cached-at": null, "is-fresh": false })),
  countUnsentBattleAnalysisSubmissions: vi.fn(async () => 0),
  retryBattleAnalysisLocalSubmissions: vi.fn(async () => 0),
  clearBattleAnalysisKeyCache: vi.fn(),
  submitBattleAnalysisBatch: vi.fn(async (batch) => batch),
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
  it("記録済みの左右を入れ替えると履歴とフィニッシュ率も反転する", () => {
    const user = { uid: "battle-swap-test" } as User;
    localStorage.setItem("beyrate-battle-analysis-draft-v1:" + user.uid, JSON.stringify({
      "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
      "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
      events: [{ side: "left", finish: "spin" }],
    }));
    render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
    expect(screen.getByRole("region", { name: "フィニッシュ内訳" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "左右のカスタムを入れ替える" }));
    expect(screen.getByRole("button", { name: "左右のカスタムを入れ替える" })).toBeInTheDocument();
    expect(screen.getByText("1 / 50 件")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "フィニッシュ内訳" })).toHaveTextContent("100.0%");
  });

  it("他ユーザーの送信済み50件も登録カードとして表示し、クリックで期待勝率と割合を確認できる", async () => {
    const user = { uid: "viewer-user" } as User;
    localStorage.removeItem("beyrate-battle-analysis-draft-v1:" + user.uid);
    vi.mocked(loadBattleAnalysisBatches).mockResolvedValueOnce({ batches: [{
      version: 1,
      "batch-id": "another-owner-batch",
      "owner-id": "different-user",
      "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
      "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
      events: Array.from({ length: 50 }, () => ({ side: "right" as const, finish: "burst" as const })),
      "created-at": "2026-11-10T10:00:00Z",
    }], "cached-at": Date.now(), "is-fresh": true });
    render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
    const card = await screen.findByRole("button", { name: /対戦カード：ブレードA.*vs.*グローリーワルキューレ/ });
    expect(card).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "登録データ一覧" })).toBeInTheDocument();
    expect(card).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(card);
    expect(card).toHaveAttribute("aria-expanded", "true");
    const detail = screen.getByRole("article", { name: "対戦分析の詳細" });
    expect(detail).toHaveTextContent("4ポイント先取の期待勝率");
    expect(detail).toHaveTextContent("100.0%");
    expect(detail).toHaveTextContent("50件");
    expect(detail).toHaveTextContent("バースト");
    expect(screen.getByText("50件の対戦記録を表示")).toBeInTheDocument();
    expect(detail).not.toHaveTextContent("different-user");
  });

  it("別の投稿は混合せず、その投稿の50件だけを表示する", async () => {
    const user = { uid: "other-batches-viewer" } as User;
    localStorage.removeItem("beyrate-battle-analysis-draft-v1:" + user.uid);
    vi.mocked(loadBattleAnalysisBatches).mockResolvedValueOnce({ batches: [
      {
        version: 1,
        "batch-id": "left-wins",
        "owner-id": "other-a",
        "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
        "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
        events: Array.from({ length: 50 }, () => ({ side: "left" as const, finish: "spin" as const })),
        "created-at": "2026-11-11T10:00:00Z",
      },
      {
        version: 1,
        "batch-id": "right-wins",
        "owner-id": "other-b",
        "left-bey": { parts: ["RaBl-A", "Bi-LR"] },
        "right-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
        events: Array.from({ length: 50 }, () => ({ side: "right" as const, finish: "over" as const })),
        "created-at": "2026-11-10T10:00:00Z",
      },
    ], "cached-at": Date.now(), "is-fresh": true });
    render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
    const cards = await screen.findAllByRole("button", { name: /^対戦カード：/ });
    expect(cards).toHaveLength(2);
    fireEvent.click(cards[0]);
    let detail = screen.getByRole("article", { name: "対戦分析の詳細" });
    expect(detail).toHaveTextContent("左ベイの予測勝率");
    expect(detail).toHaveTextContent("100.0%");
    fireEvent.click(cards[1]);
    detail = screen.getByRole("article", { name: "対戦分析の詳細" });
    expect(cards[0]).toHaveAttribute("aria-expanded", "false");
    expect(cards[1]).toHaveAttribute("aria-expanded", "true");
    expect(detail).toHaveTextContent("右ベイの予測勝率");
    expect(detail).toHaveTextContent("オーバー");
    expect(detail).toHaveTextContent("100.0%");
  });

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
    expect(screen.getByRole("region", { name: "フィニッシュ内訳" })).toBeInTheDocument();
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

  it("先取ポイントは一度空にしてから任意の整数へ入力し直せる", () => {
    const user = { uid: "battle-analysis-points-test" } as User;
    localStorage.removeItem("beyrate-battle-analysis-draft-v1:" + user.uid);
    render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
    const input = screen.getByRole("spinbutton", { name: "先取ポイント" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "" } });
    expect(input.value).toBe("");
    expect(screen.getByRole("alert").textContent).toContain("1～20");
    fireEvent.change(input, { target: { value: "12" } });
    expect(input.value).toBe("12");
    expect(screen.queryByText("先取ポイントは1～20の整数を指定してください。")).not.toBeInTheDocument();
  });

  it("サーバーへの登録時に人間同士の対戦か確認し、キャンセルなら送信しない", () => {
    const user = { uid: "battle-analysis-human-battle-test" } as User;
    const events = Array.from({ length: 50 }, () => ({ side: "left", finish: "spin" }));
    localStorage.setItem("beyrate-battle-analysis-draft-v1:" + user.uid, JSON.stringify({
      "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
      "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
      events,
    }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const submit = vi.mocked(submitBattleAnalysisBatch);
    submit.mockClear();
    render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "50件をサーバーへ送信" }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0]).toContain("人間対人間");
    expect(confirm.mock.calls[0][0]).toContain("1人2回打ち");
    expect(submit).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it("＋ボタンから3ベイの出し順分析を開ける", () => {
    const user = { uid: "battle-analysis-three-bey-test" } as User;
    localStorage.removeItem("beyrate-battle-analysis-draft-v1:" + user.uid);
    render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
    const toggle = screen.getByRole("button", { name: /オプション：3ベイの出し順・勝率分析/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "自分の3ベイ（1～3）" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "相手の3ベイ（4～6）" })).toBeInTheDocument();
  });

  it("更新ボタンを押すとキャッシュ期限を無視してJSONを再取得する", async () => {
    const user = { uid: "manual-refresh-test" } as User;
    localStorage.removeItem("beyrate-battle-analysis-draft-v1:" + user.uid);
    const fetchBatches = vi.mocked(loadBattleAnalysisBatches);
    fetchBatches.mockClear();

    render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
    const refreshButton = screen.getByRole("button", { name: "今すぐ更新" });
    expect(refreshButton).toBeInTheDocument();
    expect(screen.queryByText("暗号化JSONのキャッシュから表示中")).not.toBeInTheDocument();
    fireEvent.click(refreshButton);
    await waitFor(() => {
      expect(fetchBatches).toHaveBeenCalledWith(true);
    });
  });

});
