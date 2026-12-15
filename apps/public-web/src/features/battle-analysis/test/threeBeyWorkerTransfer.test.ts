import { STATISTICS_PART_TYPE_IDS } from "@shared/constants";
import type { PartEntry, PartsData } from "@shared/types";
import { expect, it, vi } from "vitest";
import { analyzeThreeBeyOrders, buildThreeBeyMatchups } from "../threeBeyPrediction";
import { readThreeBeyRowsPage } from "../threeBeyRowTransfer";
import { compareThreeBeyStrategies } from "../threeBeyStrategies";
import type { ThreeBeyWorkerRequest, ThreeBeyWorkerResponse } from "../types/threeBeyWorkerType";
import type { BattleAnalysisBatch, BattleEvent, ThreeBeyDecks } from "../types";

it("転送後もWorkerに元の結果が残り、同じ均衡から上位mを再計算できる", async () => {
  const id = STATISTICS_PART_TYPE_IDS;
  const entries: [string, string][] = [
    ["r", id.ratchet],
    ["b", id.bit],
    ...Array.from({ length: 6 }, (_, index): [string, string] => [`blade-${index}`, id.blade]),
  ];
  const parts: PartsData = {
    version: 1,
    "updated-at": "",
    categories: [],
    parts: entries.map(([partId, typeId]): PartEntry => ({
      "part-id": partId,
      "type-id": typeId,
      "part-name-id": partId,
      name: partId,
      enabled: true,
    })),
  };
  const deck = (offset: number) => Array.from({ length: 3 }, (_, index) => ({
    parts: [`blade-${index + offset}`, "r", "b"],
  }));
  const decks: ThreeBeyDecks = { own: deck(0), opponent: deck(3) };
  const batches: BattleAnalysisBatch[] = decks.own.flatMap((left, i) =>
    decks.opponent.map((right, j) => {
      const leftWins = i === j ? 25 : (i + 1) % 3 === j ? 40 : 10;
      const events = Array.from({ length: 50 }, (_, index): BattleEvent => ({
        finish: "spin",
        side: index < leftWins ? "left" : "right",
      }));
      return {
        version: 1,
        "owner-id": "synthetic",
        "left-bey": left,
        "right-bey": right,
        "created-at": "",
        events,
      };
    }));
  const replies: ThreeBeyWorkerResponse[] = [];
  const fakeWorker = {
    onmessage: undefined as ((event: Pick<MessageEvent<ThreeBeyWorkerRequest>, "data">) => void) | undefined,
    postMessage(message: ThreeBeyWorkerResponse, options: StructuredSerializeOptions) {
      replies.push(structuredClone(message, options));
      if (message.type === "calculated") {
        expect(message.analysis["all-rows"].orders.byteLength).toBe(0);
      }
    },
  };
  vi.stubGlobal("self", fakeWorker);
  try {
    await import("../threeBeyAnalysis.worker");
    fakeWorker.onmessage?.({ data: { type: "calculate", decks, parts, batches, "target-points": 1 } });
    const first = replies[0];
    if (first?.type !== "calculated" || !first.comparison) throw new Error("計算結果が返りませんでした。");
    const original = analyzeThreeBeyOrders(buildThreeBeyMatchups(decks.own, decks.opponent, batches, parts), 1);
    expect(original["all-rows"]).toHaveLength(9);
    expect(readThreeBeyRowsPage(first.analysis["all-rows"], 0, 100)).toEqual(original["all-rows"]);
    expect(first.comparison["opponent-nash-orders"].length).toBeGreaterThanOrEqual(2);

    fakeWorker.onmessage?.({ data: { type: "change-top-count", "request-id": 7, count: 2 } });
    expect(replies[1]).toEqual({
      type: "top-count-changed",
      "request-id": 7,
      comparison: compareThreeBeyStrategies(original, 2, first.comparison.equilibrium),
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

// 全11,664行を通す回帰は、並列のカバレッジ計測でも検算が終わるまで待つ。
const FULL_ORDER_REGRESSION_TIMEOUT_MS = 45_000;
it.each([0.8, 0.7])("4点先取で循環する勝率%fの均衡も元の検算基準を満たす", (edge) => {
  const matchups = Array.from({ length: 9 }, (_, index): import("../types").MatchupPointDistribution => {
    const own = Math.floor(index / 3);
    const opponent = index % 3;
    const leftWin = own === opponent ? 0.5 : (own + 1) % 3 === opponent ? edge : Number((1 - edge).toFixed(1));
    return {
      "own-index": own,
      "opponent-index": opponent,
      "sample-count": 50,
      probabilities: [leftWin, 0, 0, 1 - leftWin, 0, 0],
    };
  });
  const analysis = analyzeThreeBeyOrders(matchups, 4);
  expect(analysis["all-rows"]).toHaveLength(11_664);
  const comparison = compareThreeBeyStrategies(analysis, 2);
  expect(comparison?.equilibrium["own-win-rate"]).toBeCloseTo(50, 8);
  expect(comparison?.equilibrium["exploitability-points"]).toBeLessThanOrEqual(1e-5);
  expect(comparison?.["own-best-response-vs-opponent-top"]["opponent-count"]).toBe(2);
}, FULL_ORDER_REGRESSION_TIMEOUT_MS);
