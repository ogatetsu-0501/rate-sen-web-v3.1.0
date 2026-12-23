import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { User } from "firebase/auth";
import type { PartsData } from "@shared/types";
import type { BattleAnalysisBatch } from "../types";
import { BattleAnalysisView } from "../BattleAnalysisView";
import { loadBattleAnalysisBatches, submitBattleAnalysisBatch } from "../battleAnalysisStore";

vi.mock("../battleAnalysisStore", () => ({
  loadBattleAnalysisBatches: vi.fn(async () => []),
  submitBattleAnalysisBatch: vi.fn(async (batch: BattleAnalysisBatch) => ({ ...batch, "batch-id": "test-batch" })),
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
  it("登録一覧の通信失敗は未送信の入力欄に出さず、一覧で再試行できる", async () => {
    const user = { uid: "fixture-battle-retry" } as User;
    vi.mocked(loadBattleAnalysisBatches).mockRejectedValueOnce(new Error("合成の取得エラー"));
    localStorage.setItem("beyrate-battle-analysis-draft-v1:" + user.uid, JSON.stringify({
      "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
      "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
      events: [{ side: "left", finish: "spin" }],
    }));
    render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
    const saved = within(screen.getByRole("region", { name: "登録データ一覧" }));
    const unsent = within(screen.getByRole("region", { name: "未送信の対戦履歴" }));
    const prediction = within(screen.getByRole("region", { name: "Nポイント先取 勝率予測" }));
    expect(prediction.getByText("サーバー記録を取得しています…")).toBeInTheDocument();
    expect(prediction.getByRole("heading", { name: /サーバー件数未取得/ })).toBeInTheDocument();
    expect(prediction.queryByRole("heading", { name: /サーバー全0件/ })).not.toBeInTheDocument();
    expect(prediction.getByText("左ベイの予測勝率").parentElement).toHaveTextContent("100.0%");
    expect(saved.getByRole("status")).toHaveTextContent("登録データを読み込んでいます");
    expect(saved.getByRole("heading", { level: 2, name: "登録データ一覧" })).toBeInTheDocument();
    expect(await saved.findByRole("alert")).toHaveTextContent("合成の取得エラー");
    expect(unsent.queryByRole("alert")).not.toBeInTheDocument();
    expect(prediction.getByText(/登録データ一覧.*から再読み込み/)).toBeInTheDocument();
    expect(prediction.getAllByRole("cell", { name: "未取得" }).length).toBeGreaterThan(0);
    expect(prediction.queryByRole("heading", { name: /サーバー全0件/ })).not.toBeInTheDocument();
    expect(saved.queryByText("登録済みの対戦記録はありません。")).not.toBeInTheDocument();
    fireEvent.click(saved.getByRole("button", { name: "登録データを再読み込み" }));
    expect(await saved.findByText("登録済みの対戦記録はありません。")).toBeInTheDocument();
    expect(saved.getByRole("heading", { level: 2, name: "登録データ一覧（0件）" })).toBeInTheDocument();
    expect(saved.queryByRole("alert")).not.toBeInTheDocument();
    expect(prediction.getByRole("heading", { name: /サーバー全0件/ })).toBeInTheDocument();
    expect(prediction.queryByRole("cell", { name: "未取得" })).not.toBeInTheDocument();
    expect(prediction.queryByText(/登録データ一覧.*から再読み込み/)).not.toBeInTheDocument();
    expect(prediction.getByText("左ベイの予測勝率").parentElement).toHaveTextContent("100.0%");
  });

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
    vi.mocked(loadBattleAnalysisBatches).mockResolvedValueOnce([{
      version: 1,
      "batch-id": "another-owner-batch",
      "owner-id": "different-user",
      "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
      "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
      events: Array.from({ length: 50 }, () => ({ side: "right" as const, finish: "burst" as const })),
      "created-at": "2026-11-10T10:00:00Z",
    }]);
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
    const view = within(detail);
    expect(view.getByText("左ベイの予測勝率").parentElement).toHaveTextContent("0.0%");
    expect(view.getByText("右ベイの予測勝率").parentElement).toHaveTextContent("100.0%");
    const table = within(view.getByRole("table"));
    expect(table.getByRole("columnheader", { name: "割合" })).toBeInTheDocument();
    const burst = within(table.getByRole("row", { name: /^右ベイ バースト/ }));
    expect(burst.getByRole("cell", { name: "50件" })).toBeInTheDocument();
    expect(burst.getByRole("cell", { name: "100.0%" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("spinbutton", { name: "先取ポイント" }), { target: { value: "" } });
    expect(view.getByText("左ベイの予測勝率").parentElement).toHaveTextContent("—");
    expect(view.getByText("右ベイの予測勝率").parentElement).toHaveTextContent("—");
    expect(burst.getByRole("cell", { name: "50件" })).toBeInTheDocument();
    expect(burst.getByRole("cell", { name: "100.0%" })).toBeInTheDocument();
    expect(detail).not.toHaveTextContent("different-user");
  });

  it("別の投稿は混合せず、その投稿の50件だけを表示する", async () => {
    const user = { uid: "other-batches-viewer" } as User;
    localStorage.removeItem("beyrate-battle-analysis-draft-v1:" + user.uid);
    vi.mocked(loadBattleAnalysisBatches).mockResolvedValueOnce([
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
    ]);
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

  it.each([true, false])("0件では保存済み構成だけを復元する（保存あり: %s）", async (saved) => {
    const user = { uid: "fixture-draft-zero-events" } as User;
    const key = "beyrate-battle-analysis-draft-v1:" + user.uid;
    const submitCalls = vi.mocked(submitBattleAnalysisBatch).mock.calls.length;
    try {
      if (saved) {
        localStorage.setItem(key, JSON.stringify({
          "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
          "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
          events: [],
        }));
      } else {
        localStorage.removeItem(key);
      }
      await act(async () => {
        render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
      });

      if (saved) {
        expect(screen.getByRole("button", { name: /ブレードA/ })).toBeEnabled();
        expect(screen.getByRole("button", { name: /グローリーワルキューレ/ })).toBeEnabled();
        expect(screen.queryByText("パーツ未選択")).not.toBeInTheDocument();
      } else {
        expect(screen.queryByRole("button", { name: /ブレードA|グローリーワルキューレ/ })).not.toBeInTheDocument();
        expect(screen.getAllByText("パーツ未選択")).toHaveLength(2);
      }
      expect(screen.getByLabelText("左ベイのパーツ名")).toBeEnabled();
      expect(screen.getByRole("button", { name: "0件をサーバーへ送信" })).toBeDisabled();
      expect(submitBattleAnalysisBatch).toHaveBeenCalledTimes(submitCalls);
    } finally {
      localStorage.removeItem(key);
    }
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
    expect(leftInput.getAttribute("list")).toBe("analysis-parts-left");
    expect(rightInput.getAttribute("list")).toBe("analysis-parts-right");
    expect(document.getElementById("analysis-parts-left")?.querySelector('option[value="ブレードA"]')).not.toBeNull();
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
    expect(leftInput).toBeDisabled();
    expect(rightInput).toBeDisabled();
    expect(addLeft).toBeDisabled();
    expect(addRight).toBeDisabled();
    expect(rightSpin).toBeEnabled();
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

  it.each([false, true])("取得済み一覧が送信成功の後から着いても、保存した記録を1件だけ表示する (%s)", async includesSaved => {
    const user = { uid: "battle-list-after-submit-" + includesSaved } as User;
    const draft = {
      "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
      "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
      events: Array.from({ length: 50 }, () => ({ side: "left" as const, finish: "spin" as const })),
    };
    const stored = { ...draft, version: 1 as const, "created-at": "2026-12-12T10:00:00Z",
      "owner-id": user.uid, "batch-id": "confirmed-during-load" };
    const previous = { ...stored, "batch-id": "listed-before", "created-at": "2026-12-11T10:00:00Z" };
    localStorage.setItem("beyrate-battle-analysis-draft-v1:" + user.uid, JSON.stringify(draft));
    let finishList!: (items: BattleAnalysisBatch[]) => void;
    vi.mocked(loadBattleAnalysisBatches).mockReturnValueOnce(new Promise(resolve => { finishList = resolve; }));
    vi.mocked(submitBattleAnalysisBatch).mockResolvedValueOnce(stored);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: "50件をサーバーへ送信" }));
      expect(await screen.findByText("50件を送信しました。大会データには反映されません。")).toBeInTheDocument();
      expect(vi.mocked(submitBattleAnalysisBatch)).toHaveBeenLastCalledWith({
        ...draft, version: 1, "owner-id": user.uid, "created-at": expect.any(String),
      });
      // 成功表示とは別に、端末の下書き保存が完了したことを待つ。
      await waitFor(() => {
        expect(JSON.parse(localStorage.getItem("beyrate-battle-analysis-draft-v1:" + user.uid)!)).toEqual({
          ...draft, events: [],
        });
      });
      await act(async () => finishList(includesSaved ? [previous, stored] : [previous]));
      const saved = within(screen.getByRole("region", { name: "登録データ一覧" }));
      expect(saved.getAllByRole("button", { name: /^対戦カード：/ })).toHaveLength(2);
      expect(saved.getAllByText(/登録日：2026-12-12/)).toHaveLength(1);
      expect(saved.getAllByText(/登録日：2026-12-11/)).toHaveLength(1);
      expect(saved.queryByRole("status")).not.toBeInTheDocument();
    } finally {
      confirm.mockRestore();
    }
  });

  it("一覧取得が失敗しても、送信済みの記録は比較に残して全件とは扱わない", async () => {
    const user = { uid: "battle-prediction-partial" } as User;
    const draft = {
      "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
      "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
      events: Array.from({ length: 50 }, () => ({ side: "left" as const, finish: "spin" as const })),
    };
    const stored = { ...draft, version: 1 as const, "created-at": "2026-12-12T10:00:00Z",
      "owner-id": user.uid, "batch-id": "partial-confirmed" };
    localStorage.setItem("beyrate-battle-analysis-draft-v1:" + user.uid, JSON.stringify(draft));
    let failList!: (error: Error) => void;
    vi.mocked(loadBattleAnalysisBatches).mockReturnValueOnce(new Promise((_resolve, reject) => { failList = reject; }));
    let finishRetry!: (items: BattleAnalysisBatch[]) => void;
    vi.mocked(loadBattleAnalysisBatches).mockReturnValueOnce(new Promise(resolve => { finishRetry = resolve; }));
    vi.mocked(submitBattleAnalysisBatch).mockResolvedValueOnce(stored);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
      const prediction = within(screen.getByRole("region", { name: "Nポイント先取 勝率予測" }));
      const saved = within(screen.getByRole("region", { name: "登録データ一覧" }));
      fireEvent.click(screen.getByRole("button", { name: "50件をサーバーへ送信" }));
      expect(await prediction.findByRole("heading", { name: /取得済みの記録のみ 50件/ })).toBeInTheDocument();
      await act(async () => failList(new Error("")));
      expect(await saved.findByRole("alert")).toHaveTextContent("サーバー記録を取得できませんでした。");
      expect(prediction.getByText(/登録データ一覧.*から再読み込み/)).toBeInTheDocument();
      expect(prediction.getByRole("heading", { name: /取得済みの記録のみ 50件/ })).toBeInTheDocument();
      expect(prediction.queryByRole("heading", { name: /サーバー全50件/ })).not.toBeInTheDocument();
      expect(saved.getAllByRole("button", { name: /^対戦カード：/ })).toHaveLength(1);

      fireEvent.click(saved.getByRole("button", { name: "登録データを再読み込み" }));
      expect(saved.getByRole("status")).toHaveTextContent("登録データを読み込んでいます");
      expect(saved.queryByRole("alert")).not.toBeInTheDocument();
      expect(saved.getAllByRole("button", { name: /^対戦カード：/ })).toHaveLength(1);
      expect(prediction.getByRole("heading", { name: /取得済みの記録のみ 50件/ })).toBeInTheDocument();
      await act(async () => finishRetry([stored]));
      expect(await prediction.findByRole("heading", { name: /サーバー全50件/ })).toBeInTheDocument();
      expect(saved.getAllByRole("button", { name: /^対戦カード：/ })).toHaveLength(1);
      expect(prediction.queryByText(/登録データ一覧.*から再読み込み/)).not.toBeInTheDocument();
    } finally {
      confirm.mockRestore();
    }
  });

  it("3ベイの案内に現行の最大試合数と全組み合わせ数を表示する", () => {
    const user = { uid: "fixture-three-bey-rule-display" } as User;
    render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /オプション：3ベイの出し順・勝率分析/ }));
    const target = screen.getByRole("spinbutton", { name: "先取ポイント" });
    const scenarios = [
      ["1", 1, "9"], ["2", 3, "36"], ["3", 5, "1,296"], ["4", 7, "11,664"],
    ] as const;
    for (const [value, maxMatches, count] of scenarios) {
      fireEvent.change(target, { target: { value } });
      expect(screen.getByText(new RegExp(`${value}pt先取は最大${maxMatches}試合`)))
        .toHaveTextContent(`合計${count}通り`);
    }
    fireEvent.change(target, { target: { value: "5" } });
    expect(screen.getByText(/3ベイ全探索は1〜4pt先取に対応/)).toBeInTheDocument();
    expect(screen.queryByText(/5pt先取は最大/)).not.toBeInTheDocument();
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

});

it("先取ポイントを変えると未送信とサーバー両方の勝率を更新し、反転時も同じ記録を使う", async () => {
  const user = { uid: "fixture-battle-target" } as User;
  const leftBey = { parts: ["Bl-A", "Ra-A", "Bi-A"] };
  const rightBey = { parts: ["RaBl-A", "Bi-LR"] };
  localStorage.setItem("beyrate-battle-analysis-draft-v1:" + user.uid, JSON.stringify({
    "left-bey": leftBey, "right-bey": rightBey,
    events: [{ side: "left", finish: "extreme" }, { side: "right", finish: "spin" }],
  }));
  vi.mocked(loadBattleAnalysisBatches).mockResolvedValueOnce([{
    version: 1, "batch-id": "fixture-target-reversed", "owner-id": "fixture-owner",
    "left-bey": rightBey, "right-bey": leftBey,
    events: Array.from({ length: 25 }, () => [
      { side: "right" as const, finish: "extreme" as const },
      { side: "left" as const, finish: "spin" as const },
    ]).flat(),
    "created-at": "2026-11-10T10:00:00Z",
  }]);
  render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
  const prediction = within(screen.getByRole("region", { name: "Nポイント先取 勝率予測" }));
  await prediction.findByRole("heading", { name: /サーバー全50件/ });
  const target = prediction.getByRole("spinbutton", { name: "先取ポイント" });
  const comparisonRow = () => within(prediction.getByRole("row", { name: /ブレード × ラチェット × ビット/ }));
  for (const [value, expected] of [["1", "50.0%"], ["2", "75.0%"]]) {
    fireEvent.change(target, { target: { value } });
    expect(comparisonRow().getAllByRole("cell", { name: expected })).toHaveLength(2);
    expect(comparisonRow().getByRole("cell", { name: "50" })).toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole("button", { name: "左右のカスタムを入れ替える" }));
  expect(comparisonRow().getAllByRole("cell", { name: "25.0%" })).toHaveLength(2);
  expect(prediction.getByRole("heading", { name: /サーバー全50件/ })).toBeInTheDocument();
});

it("公開分析の先取ポイント変更と3ベイ検索で候補ごとのパーツ再索引を繰り返さない", async () => {
  const catalog: PartsData["parts"] = [
    ...parts.parts,
    ...Array.from({ length: 300 - parts.parts.length }, (_, index) => ({
      "part-id": `Bl-synthetic-${index}`, "type-id": "Bl", "part-name-id": `synthetic-${index}`,
      name: `合成候補${index}`, enabled: true,
    })),
  ];
  const read = vi.spyOn(catalog, "map");
  const user = { uid: "fixture-battle-index" } as User;
  vi.mocked(loadBattleAnalysisBatches).mockResolvedValue([]);
  await act(async () => {
    render(<BattleAnalysisView user={user} parts={{ ...parts, parts: catalog }} onOpenLogin={vi.fn()} />);
  });
  fireEvent.click(screen.getByRole("button", { name: /オプション：3ベイの出し順・勝率分析/ }));
  const target = screen.getByRole("spinbutton", { name: "先取ポイント" });
  const firstBeySearch = screen.getAllByLabelText("ベイ1のパーツ名")[0];
  expect(read).toHaveBeenCalled();
  read.mockClear();

  for (const value of ["2", "3", "4"]) fireEvent.change(target, { target: { value } });
  expect(target).toHaveValue(4);
  // 勝率の再計算は残す。先取ポイントを変えてもパーツ索引は作り直さない。
  expect(read.mock.calls.length).toBe(0);
  read.mockClear();
  fireEvent.change(firstBeySearch, { target: { value: "合成候補" } });
  expect(firstBeySearch).toHaveValue("合成候補");
  expect(read).not.toHaveBeenCalled();
  read.mockRestore();
});

it("詳細対戦の送信失敗に理由がなくても、合成50件を保持して案内する", async () => {
  const user = { uid: "battle-analysis-blank-submit-error" } as User;
  const events = Array.from({ length: 50 }, () => ({ side: "left", finish: "spin" }));
  const key = "beyrate-battle-analysis-draft-v1:" + user.uid;
  localStorage.setItem(key, JSON.stringify({
    "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
    "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
    events,
  }));
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  const submit = vi.mocked(submitBattleAnalysisBatch);
  submit.mockClear().mockRejectedValueOnce(new Error(""));
  try {
    render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
    const button = screen.getByRole("button", { name: "50件をサーバーへ送信" });
    fireEvent.click(button);
    expect(await screen.findByRole("alert")).toHaveTextContent("送信に失敗しました。");
    expect(button).toBeEnabled();
    expect(JSON.parse(localStorage.getItem(key) || "null").events).toHaveLength(50);
    expect(confirm).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledOnce();
  } finally {
    confirm.mockRestore();
    localStorage.removeItem(key);
  }
});

it("利用者が切り替わっても別人の下書きを書かず、前の送信応答で新しい入力を消さない", async () => {
  const first = { uid: "battle-analysis-draft-owner-a" } as User;
  const second = { uid: "battle-analysis-draft-owner-b" } as User;
  const key = (user: User) => "beyrate-battle-analysis-draft-v1:" + user.uid;
  const fixture = (count: number) => ({
    "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
    "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
    events: Array.from({ length: count }, () => ({ side: "left" as const, finish: "spin" as const })),
  });
  const previous = fixture(50);
  const next = fixture(2);
  localStorage.setItem(key(first), JSON.stringify(previous));
  localStorage.setItem(key(second), JSON.stringify(next));
  const writes = vi.spyOn(Storage.prototype, "setItem");
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  let resolve!: (batch: BattleAnalysisBatch) => void;
  vi.mocked(submitBattleAnalysisBatch).mockReturnValueOnce(new Promise(done => { resolve = done; }));
  try {
    const login = vi.fn();
    const { rerender } = render(<BattleAnalysisView user={first} parts={parts} onOpenLogin={login} />);
    fireEvent.click(screen.getByRole("button", { name: "50件をサーバーへ送信" }));
    rerender(<BattleAnalysisView user={second} parts={parts} onOpenLogin={login} />);
    expect(screen.getByText("2 / 50 件")).toBeInTheDocument();

    await act(async () => resolve({
      ...previous, version: 1, "owner-id": first.uid, "created-at": "2026-12-14T00:00:00Z",
      "batch-id": "fixture-previous-account",
    }));
    expect(screen.getByText("2 / 50 件")).toBeInTheDocument();
    expect(screen.queryByText(/50件を送信しました/)).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(key(second)) || "null")).toEqual(next);
    const secondWrites = writes.mock.calls.filter(([name]) => name === key(second));
    expect(secondWrites.length).toBeGreaterThanOrEqual(1);
    expect(secondWrites.map(([, value]) => JSON.parse(value))).toEqual(secondWrites.map(() => next));
  } finally {
    writes.mockRestore();
    confirm.mockRestore();
    localStorage.removeItem(key(first));
    localStorage.removeItem(key(second));
  }
});

it.each([
  ["2026-12-12T23:45:00-08:00", "2026-12-12"],
  ["2026-12-12", "2026-12-12"],
  ["2026-12-1", "2026-12-1"],
])("一覧と詳細で登録日 %s の先頭の日付を変換せず表示する", async (createdAt, expected) => {
  const user = { uid: "fixture-batch-date" } as User;
  vi.mocked(loadBattleAnalysisBatches).mockResolvedValueOnce([{
    version: 1, "owner-id": user.uid, "created-at": createdAt, "batch-id": "fixture-batch",
    "left-bey": { parts: ["Bl-A", "Ra-A", "Bi-A"] },
    "right-bey": { parts: ["RaBl-A", "Bi-LR"] },
    events: Array.from({ length: 50 }, () => ({ side: "left" as const, finish: "spin" as const })),
  }]);
  render(<BattleAnalysisView user={user} parts={parts} onOpenLogin={vi.fn()} />);
  const card = await screen.findByRole("button", { name: /^対戦カード：/ });
  expect(within(card).getByText(/登録日：/).textContent).toBe(`登録日：${expected}　記録数：50件`);
  fireEvent.click(card);
  const detail = screen.getByRole("article", { name: "対戦分析の詳細" });
  expect(within(detail).getByText(/登録日：/).textContent).toBe(`登録日：${expected} / 記録数：50件`);
});
