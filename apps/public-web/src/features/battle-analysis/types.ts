import type { BeyDefinition, PartsData } from "@shared/types";
import type { BeyFeatureType } from "@public/lib/beyFeatures";

/** 1シュートの決まり手。無得点の引き分けは登録しません。 */
export type FinishType = "spin" | "over" | "burst" | "extreme";
export type BattleSide = "left" | "right";

export interface BattleEvent {
  side: BattleSide;
  finish: FinishType;
}

/** 大会の戦績とは独立した、50件以上の検証用シュート記録です。 */
export type BattleBatchLoadState =
  | { status: "loading" }
  | { status: "unavailable"; error: string }
  | { status: "ready"; hasUnreadableArchiveRows?: true };

export interface BattleAnalysisBatch {
  version: 1;
  /** Firestore文書ID。JSON公開後の重複読み込みを防ぎます。 */
  "batch-id"?: string;
  "owner-id": string;
  "left-bey": BeyDefinition;
  "right-bey": BeyDefinition;
  events: BattleEvent[];
  "created-at": string;
}

export interface FinishDistributionRow {
  side: BattleSide;
  finish: FinishType;
  count: number;
  "percent-of-all": number;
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

/** ゼロ和ゲームの混合ナッシュ均衡。各要素は出し順ごとの選択確率です。 */
export interface ZeroSumNashEquilibrium {
  "own-probabilities": number[];
  "opponent-probabilities": number[];
  "own-win-rate": number;
  "exploitability-points": number;
}

/** 均衡戦略に含まれる出し順と、その採用確率を表します。 */
export interface ThreeBeyMixedOrder {
  order: number[];
  probability: number;
}

/** 相手ランダム・相手均衡・相手の均衡上位mに対する戦略比較です。 */
export interface ThreeBeyStrategyComparison {
  equilibrium: ZeroSumNashEquilibrium;
  "own-nash-orders": ThreeBeyMixedOrder[];
  "opponent-nash-orders": ThreeBeyMixedOrder[];
  "own-nash-vs-random": {
    "own-win-rate": number;
  };
  "random-vs-opponent-nash": {
    "own-win-rate": number;
  };
  "own-best-response-vs-opponent-top": {
    "opponent-count": number;
    "own-order": number[];
    "own-win-rate": number;
  };
}

export interface ThreeBeyOrderViewProps {
  parts: import("@shared/types").PartsData;
  batches: BattleAnalysisBatch[];
  userUid: string;
  targetPoints: number | null;
}

export interface BattleDraftHistoryProps {
  eventCount: number;
  sortedHistory: Array<{ event: BattleAnalysisDraft["events"][number]; number: number }>;
  canSubmit: boolean;
  isSubmitting: boolean;
  message: string;
  error: string;
  undoLastResult: () => void;
  clearDraft: () => void;
  submitResults: () => Promise<void>;
}

/** JSON・Firestoreを統合した投稿は、投稿者を問わずカードで閲覧できます。 */
export interface BattleAnalysisBatchListProps {
  batches: BattleAnalysisBatch[];
  parts: PartsData;
  targetPoints: number | null;
  loadState: BattleBatchLoadState;
  onRetry: () => void;
}

export interface PackedThreeBeyRows {
  readonly "order-length": number;
  readonly orders: Uint16Array<ArrayBuffer>;
  readonly "win-rates": Float64Array<ArrayBuffer>;
}

export type ThreeBeyDisplayAnalysis = Omit<ThreeBeyOrderAnalysis, "all-rows"> & {
  "all-rows": PackedThreeBeyRows;
};

export interface ThreeBeyWorkerState {
  analysis: ThreeBeyDisplayAnalysis | null;
  basis: ThreeBeyStrategyComparison | null;
  comparison: ThreeBeyStrategyComparison | null;
  "is-calculating": boolean;
  error: string;
}

export interface BattlePredictionPanelProps {
  leftBeyLabel: string;
  rightBeyLabel: string;
  targetPointsInput: string;
  setTargetPointsInput: (value: string) => void;
  hasValidTarget: boolean;
  ownWinRate: number | null;
  serverFinishDistribution: FinishDistributionRow[];
  comparisons: FeatureComparison[];
  serverStatus: BattleBatchLoadState["status"];
  hasServerRecords: boolean;
}

export interface BattleSideEditorProps {
  label: string;
  dataListId: string;
  selectedParts: readonly { id: string; name: string }[];
  candidates: readonly Pick<PartsData["parts"][number], "part-id" | "name">[];
  categories: readonly Pick<PartsData["categories"][number], "type-id" | "name">[];
  categoryId: string;
  partSearch: string;
  isLocked: boolean;
  canRecord: boolean;
  onRemovePart: (partId: string) => void;
  onChangeCategory: (categoryId: string) => void;
  onSearch: (search: string) => void;
  onAddPart: () => void;
  onRecordResult: (finish: FinishType) => void;
}

export interface ThreeBeyOrderResultsProps {
  analysis: ThreeBeyWorkerState["analysis"];
  nashBasis: ThreeBeyWorkerState["basis"];
  strategyComparison: ThreeBeyWorkerState["comparison"];
  decks: ThreeBeyDecks;
  beyText: (bey: BeyDefinition) => string;
  ownOrderCount: number;
  combinationCount: number;
  opponentTopCount: number;
  opponentTopCountInput: string;
  setOpponentTopCountInput: (value: string) => void;
}

export interface BattleFinishDistributionTableProps {
  rows: FinishDistributionRow[];
  percentLabel: string;
}

export interface BattleLocalFinishDistributionProps {
  eventCount: number;
  rows: FinishDistributionRow[];
}
