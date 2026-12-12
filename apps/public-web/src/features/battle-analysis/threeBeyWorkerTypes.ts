import type { PartsData } from "@shared/types";
import type {
  BattleAnalysisBatch,
  ThreeBeyDecks,
  ThreeBeyStrategyComparison,
} from "./types";

import type { ThreeBeyDisplayAnalysis } from "./threeBeyRowTransfer";

/**
 * UIと計算ワーカーの通信形式です。
 * DOMの要素や関数は渡さず、シリアライズできるデータだけを受け渡します。
 */
export type ThreeBeyWorkerRequest =
  | {
    type: "calculate";
    decks: ThreeBeyDecks;
    parts: PartsData;
    batches: BattleAnalysisBatch[];
    "target-points": number;
  }
  | {
    type: "change-top-count";
    "request-id": number;
    count: number;
  };

export type ThreeBeyWorkerResponse =
  | {
    type: "calculated";
    analysis: ThreeBeyDisplayAnalysis;
    comparison: ThreeBeyStrategyComparison | null;
  }
  | {
    type: "top-count-changed";
    "request-id": number;
    comparison: ThreeBeyStrategyComparison | null;
  }
  | {
    type: "calculation-error";
    message: string;
  };

