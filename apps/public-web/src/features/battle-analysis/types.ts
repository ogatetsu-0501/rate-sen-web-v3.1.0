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
