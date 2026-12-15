import { MAX_SUBMISSION_EVENTS, MIN_SUBMISSION_EVENTS } from "@shared/battle-analysis-count.mjs";
import type { BeyDefinition, PartsData } from "@shared/types";
import { BEY_FEATURE_LABELS, createBeyFeatureReader } from "@public/lib/beyFeatures";
import type { BeyFeatureType } from "@public/lib/beyFeatures";
import { isCompleteBeyAssembly } from "@core/beyAssembly";
import type {
  BattleAnalysisBatch,
  BattleEvent,
  BattleSide,
  BattleAnalysisDraft,
  FinishDistributionRow,
  FeatureComparison,
  FinishType,
} from "./types";

export const DEFAULT_TARGET_POINTS = 4;
export const MAX_TARGET_POINTS = 20;

export const FINISH_POINTS: Record<FinishType, number> = {
  spin: 1,
  over: 2,
  burst: 2,
  extreme: 3,
};

const FINISH_TYPES: FinishType[] = ["spin", "over", "burst", "extreme"];

export const FINISH_LABELS: Record<FinishType, string> = {
  spin: "スピン",
  over: "オーバー",
  burst: "バースト",
  extreme: "エクストリーム",
};

/** 比較対象は、大会データではなく分析機能の投稿データだけです。 */
/**
 * 左右を反転した場合は勝者も反転し、決まり手の種類と入力順を保持します。
 * 過去に入力した結果が反対側のベイの勝ちとして集計される事故を防ぎます。
 */
export function swapAnalysisSides(draft: BattleAnalysisDraft): BattleAnalysisDraft {
  return {
    "left-bey": draft["right-bey"],
    "right-bey": draft["left-bey"],
    events: draft.events.map((event) => ({
      side: event.side === "left" ? "right" : "left",
      finish: event.finish,
    })),
  };
}

/** 左右4種類ずつの決まり手件数を、全記録数に対する割合で返します。 */
export function calculateFinishDistribution(events: readonly BattleEvent[]): FinishDistributionRow[] {
  const counts: Record<BattleSide, Record<FinishType, number>> = {
    left: { spin: 0, over: 0, burst: 0, extreme: 0 },
    right: { spin: 0, over: 0, burst: 0, extreme: 0 },
  };
  let validCount = 0;
  // 正常な記録だけを1回で数え、分母にも同じ記録を使います。
  events.forEach(event => {
    if (!isValidBattleEvent(event)) return;
    counts[event.side][event.finish] += 1;
    validCount += 1;
  });
  return (["left", "right"] as const).flatMap(side =>
    FINISH_TYPES.map(finish => {
      const count = counts[side][finish];
      return {
        side,
        finish,
        count,
        "percent-of-all": validCount ? count / validCount * 100 : 0,
      };
    }),
  );
}

export const ANALYSIS_FEATURE_TYPES: BeyFeatureType[] = [
  "blade",
  "blade-bit",
  "blade-ratchet",
  "ratchet-bit",
  "ratchet",
  "bit",
  "blade-ratchet-bit",
];

export { BEY_FEATURE_LABELS };

export function isValidBattleEvent(event: unknown): event is BattleEvent {
  if (!event || typeof event !== "object") {
    return false;
  }
  const candidate = event as Partial<BattleEvent>;
  const isValidSide = candidate.side === "left" || candidate.side === "right";
  const isValidFinish = candidate.finish === "spin" || candidate.finish === "over"
    || candidate.finish === "burst" || candidate.finish === "extreme";
  return isValidSide && isValidFinish;
}

/**
 * 各シュートの得点が独立・同分布と仮定し、Nポイントに先に到達する確率を
 * 動的計画法で厳密計算します。対戦ごとの勝率の単純なN乗ではありません。
 */
export function calculateFirstToNWinRate(
  events: readonly BattleEvent[],
  targetPoints: number,
): number | null {
  const isValidTarget = Number.isInteger(targetPoints)
    && targetPoints >= 1 && targetPoints <= MAX_TARGET_POINTS;
  if (!isValidTarget || !events.length) {
    return null;
  }

  const validEvents = events.filter(isValidBattleEvent);
  if (validEvents.length !== events.length) {
    return null;
  }

  const probabilities = Array.from(
    { length: targetPoints + 1 },
    () => Array<number>(targetPoints + 1).fill(0),
  );

  // 点数が大きい状態から計算し、遷移先の勝率を必ず先に確定します。
  for (let left = targetPoints; left >= 0; left -= 1) {
    for (let right = targetPoints; right >= 0; right -= 1) {
      if (left === targetPoints) {
        probabilities[left][right] = 1;
        continue;
      }
      if (right === targetPoints) {
        continue;
      }
      let total = 0;
      for (const event of validEvents) {
        const points = FINISH_POINTS[event.finish];
        const nextLeft = event.side === "left"
          ? Math.min(targetPoints, left + points) : left;
        const nextRight = event.side === "right"
          ? Math.min(targetPoints, right + points) : right;
        total += probabilities[nextLeft][nextRight];
      }
      probabilities[left][right] = total / validEvents.length;
    }
  }

  return probabilities[0][0] * 100;
}

/** 各役割のキーは共通のパーツ正規化処理から取得します。 */
/** パーツ表と対戦記録を固定し、指定条件で左右を照合する。 */
export function createBattleFeatureMatcher(
  batches: readonly BattleAnalysisBatch[],
  leftBey: BeyDefinition,
  rightBey: BeyDefinition,
  parts: PartsData,
): (type: BeyFeatureType) => BattleEvent[] {
  const readFeature = createBeyFeatureReader(parts);
  return (type) => matchBattleFeatureEvents(batches, leftBey, rightBey, type, readFeature);
}

function matchBattleFeatureEvents(
  batches: readonly BattleAnalysisBatch[],
  leftBey: BeyDefinition,
  rightBey: BeyDefinition,
  type: BeyFeatureType,
  readFeature: ReturnType<typeof createBeyFeatureReader>,
): BattleEvent[] {
  const leftKey = readFeature(leftBey, type)?.key;
  const rightKey = readFeature(rightBey, type)?.key;
  if (!leftKey || !rightKey) {
    return [];
  }

  const matched: BattleEvent[] = [];
  for (const batch of batches) {
    const batchLeftKey = readFeature(batch["left-bey"], type)?.key;
    const batchRightKey = readFeature(batch["right-bey"], type)?.key;
    const isSameOrder = batchLeftKey === leftKey && batchRightKey === rightKey;
    const isReverseOrder = batchLeftKey === rightKey && batchRightKey === leftKey;
    if (!isSameOrder && !isReverseOrder) {
      continue;
    }
    for (const event of batch.events) {
      if (!isValidBattleEvent(event)) {
        continue;
      }
      // 左右反転した投稿は勝者も反転して、入力中の左ベイ視点へ統一します。
      let side: BattleSide = event.side;
      if (!isSameOrder) {
        side = event.side === "left" ? "right" : "left";
      }
      matched.push({ side, finish: event.finish });
    }
  }
  return matched;
}

/** ブレード等の指定された構成を両ベイで照合し、左右が逆の投稿も揃えます。 */
export function getMatchingServerEvents(
  batches: readonly BattleAnalysisBatch[],
  leftBey: BeyDefinition,
  rightBey: BeyDefinition,
  parts: PartsData,
  type: BeyFeatureType,
): BattleEvent[] {
  return createBattleFeatureMatcher(batches, leftBey, rightBey, parts)(type);
}

/** 送信前の自分の予測と、送信済みのサーバー記録との差を7分類で比較します。 */
export function compareBattleFeatures(
  ownRate: number | null,
  match: ReturnType<typeof createBattleFeatureMatcher>,
  targetPoints: number,
): FeatureComparison[] {
  return ANALYSIS_FEATURE_TYPES.map((type) => {
    const referenceEvents = match(type);
    const serverRate = calculateFirstToNWinRate(referenceEvents, targetPoints);
    const difference = ownRate === null || serverRate === null
      ? null
      : ownRate - serverRate;
    return {
      type,
      "sample-count": referenceEvents.length,
      "local-win-rate": ownRate,
      "server-win-rate": serverRate,
      "difference-points": difference,
    };
  });
}

/** 詳細分析にも大会登録と同じ構成の成立条件を適用します。 */
export function validateAnalysisBey(bey: BeyDefinition, parts: PartsData): boolean {
  const hasDisabledPart = bey.parts.some((id) => {
    const selectedPart = parts.parts.find((part) => part["part-id"] === id);
    return !selectedPart?.enabled;
  });
  return !hasDisabledPart && isCompleteBeyAssembly(bey, parts.parts);
}

/** 有効なバッチだけを分析対象とし、破損した古いデータは集計に混ぜません。 */
export function isValidAnalysisBatch(value: unknown): value is BattleAnalysisBatch {
  if (!value || typeof value !== "object") {
    return false;
  }
  const item = value as Partial<BattleAnalysisBatch>;
  const hasBeys = Array.isArray(item["left-bey"]?.parts)
    && Array.isArray(item["right-bey"]?.parts);
  const hasEnoughEvents = Array.isArray(item.events)
    && item.events.length >= MIN_SUBMISSION_EVENTS
    && item.events.length <= MAX_SUBMISSION_EVENTS;
  return item.version === 1 && typeof item["owner-id"] === "string"
    && typeof item["created-at"] === "string"
    && hasBeys && hasEnoughEvents && !!item.events?.every(isValidBattleEvent);
}
