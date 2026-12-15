import {
  analyzeThreeBeyOrders,
  buildThreeBeyMatchups,
} from "./threeBeyPrediction";
import { packThreeBeyRows } from "./threeBeyRowTransfer";
import { compareThreeBeyStrategies } from "./threeBeyStrategies";
import type { ThreeBeyOrderAnalysis, ThreeBeyStrategyComparison } from "./types";
import type { ThreeBeyWorkerRequest, ThreeBeyWorkerResponse } from "./types/threeBeyWorkerType";

// Web Workerは画面とは独立したスレッドで計算します。
// 前回の均衡を保持し、上位mだけが変わった際の線形計画の再実行を省きます。
let cachedAnalysis: ThreeBeyOrderAnalysis | null = null;
let cachedComparison: ThreeBeyStrategyComparison | null = null;

function send(response: ThreeBeyWorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(response, { transfer });
}

self.onmessage = (event: MessageEvent<ThreeBeyWorkerRequest>): void => {
  const request = event.data;
  try {
    if (request.type === "calculate") {
      const matchups = buildThreeBeyMatchups(
        request.decks.own,
        request.decks.opponent,
        request.batches,
        request.parts,
      );
      cachedAnalysis = analyzeThreeBeyOrders(matchups, request["target-points"]);
      cachedComparison = compareThreeBeyStrategies(cachedAnalysis, 1);
      const rows = packThreeBeyRows(cachedAnalysis["all-rows"]);
      send({
        type: "calculated",
        analysis: { ...cachedAnalysis, "all-rows": rows },
        comparison: cachedComparison,
      }, [rows.orders.buffer, rows["win-rates"].buffer]);
      return;
    }

    // 同じ利得行列に対する均衡戦略を使い回します。
    const comparison = cachedAnalysis && cachedComparison
      ? compareThreeBeyStrategies(
        cachedAnalysis,
        request.count,
        cachedComparison.equilibrium,
      )
      : null;
    send({
      type: "top-count-changed",
      "request-id": request["request-id"],
      comparison,
    });
  } catch (error) {
    send({
      type: "calculation-error",
      message: error instanceof Error ? error.message : "3ベイ分析を実行できませんでした。",
    });
  }
};

