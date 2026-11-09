import type { BeyDefinition } from "@shared/types";
import type { BeyFeatureType } from "@public/lib/beyFeatures";

/** 1シュートの決まり手。無得点の引き分けは登録しません。 */
export type FinishType = "spin" | "over" | "burst" | "extreme";
export type BattleSide = "left" | "right";

export interface BattleEvent {
  side: BattleSide;
  finish: FinishType;
}

/** 大会の戦績とは独立した、50件以上の検証用シュート記録です。 */
export interface BattleAnalysisBatch {
  version: 1;
  "owner-id": string;
  "left-bey": BeyDefinition;
  "right-bey": BeyDefinition;
  events: BattleEvent[];
  "created-at": string;
}

export interface BattleAnalysisDraft {
  "left-bey": BeyDefinition;
  "right-bey": BeyDefinition;
  events: BattleEvent[];
}

export interface FeatureComparison {
  type: BeyFeatureType;
  "sample-count": number;
  "local-win-rate": number | null;
  "server-win-rate": number | null;
  "difference-points": number | null;
}

export interface BattleAnalysisViewProps {
  user: import("firebase/auth").User | null;
  parts: import("@shared/types").PartsData;
  onOpenLogin: () => void;
}

/** 得点別の6事象：自分の1/2/3点、相手の1/2/3点の順です。 */
export type PointOutcomeProbabilities = [number, number, number, number, number, number];

export interface MatchupPointDistribution {
  "own-index": number;
  "opponent-index": number;
  "sample-count": number;
  probabilities: PointOutcomeProbabilities | null;
}

export interface ThreeBeyDecks {
  own: BeyDefinition[];
  opponent: BeyDefinition[];
}

export interface ThreeBeyOrderRow {
  "own-order": number[];
  "opponent-order": number[];
  "own-win-rate": number;
}

export interface ThreeBeyOwnRanking {
  "own-order": number[];
  "average-win-rate": number;
  "worst-win-rate": number;
  "best-win-rate": number;
  "worst-opponent-order": number[];
  "best-opponent-order": number[];
}

export interface ThreeBeyOrderAnalysis {
  "matchups": MatchupPointDistribution[];
  "all-rows": ThreeBeyOrderRow[];
  "own-rankings": ThreeBeyOwnRanking[];
  "missing-pair-count": number;
}

/** 相手の出し順を、自分が完全ランダムに選ぶ場合の勝率が低い順に並べます。 */
export interface ThreeBeyOpponentRanking {
  "opponent-order": number[];
  "average-own-win-rate": number;
}

/** 出し順の勝率行列から求める、前提が異なる3つの戦略比較です。 */
export interface ThreeBeyStrategyComparison {
  "own-optimal-vs-random": {
    "own-order": number[];
    "own-win-rate": number;
  };
  "random-vs-opponent-optimal": {
    "opponent-order": number[];
    "own-win-rate": number;
  };
  "own-optimal-vs-opponent-top": {
    "opponent-count": number;
    "own-order": number[];
    "own-win-rate": number;
  };
  "opponent-rankings": ThreeBeyOpponentRanking[];
}

export interface ThreeBeyOrderViewProps {
  parts: import("@shared/types").PartsData;
  batches: BattleAnalysisBatch[];
  userUid: string;
  targetPoints: number | null;
}
