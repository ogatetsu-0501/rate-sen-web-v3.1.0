import { STATISTICS_PART_TYPE_IDS } from "@shared/constants";
import type { BeyDefinition, PartsData } from "@shared/types";
import { BEY_FEATURE_LABELS, buildDeckFeatures, type BeyFeatureType } from "@public/lib/beyFeatures";
import type {
  BattleAnalysisBatch,
  BattleEvent,
  BattleSide,
  FeatureComparison,
  FinishType,
} from "./types";

export const MIN_SUBMISSION_EVENTS = 50;
export const MAX_SUBMISSION_EVENTS = 500;
export const DEFAULT_TARGET_POINTS = 4;
export const MAX_TARGET_POINTS = 20;

export const FINISH_POINTS: Record<FinishType, number> = {
  spin: 1,
  over: 2,
  burst: 2,
  extreme: 3,
};

export const FINISH_LABELS: Record<FinishType, string> = {
  spin: "スピン",
  over: "オーバー",
  burst: "バースト",
  extreme: "エクストリーム",
};

/** 比較対象は、大会データではなく分析機能の投稿データだけです。 */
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
  const validSide = candidate.side === "left" || candidate.side === "right";
  const validFinish = candidate.finish === "spin" || candidate.finish === "over"
    || candidate.finish === "burst" || candidate.finish === "extreme";
  return validSide && validFinish;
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

/**
 * 一体型ラチェットについても、分析用の独立したキーを組み立てます。
 * 大会の統計ロジックは変更しません。
 */
function analysisFeatureKey(bey: BeyDefinition, type: BeyFeatureType, parts: PartsData): string | null {
  const normalKey = buildDeckFeatures([bey], type, parts).keys().next().value;
  if (normalKey) {
    return normalKey;
  }

  const resolvedParts = bey.parts
    .map((id) => parts.parts.find((part) => part["part-id"] === id))
    .filter((part) => !!part);
  const integratedRatchet = resolvedParts.find((part) => {
    return part["type-id"] === STATISTICS_PART_TYPE_IDS.ratchetBlade
      || part["type-id"] === STATISTICS_PART_TYPE_IDS.ratchetBit;
  });
  const ratchetKey = buildDeckFeatures([bey], "ratchet", parts).keys().next().value
    ?? (integratedRatchet ? `integrated-ratchet:${integratedRatchet["part-id"]}` : "");
  const bladeKey = buildDeckFeatures([bey], "blade", parts).keys().next().value;
  const bitKey = buildDeckFeatures([bey], "bit", parts).keys().next().value;

  if (type === "ratchet") {
    return ratchetKey || null;
  }
  if (type === "blade-ratchet") {
    return bladeKey && ratchetKey ? `${bladeKey}|ratchet|${ratchetKey}` : null;
  }
  if (type === "ratchet-bit") {
    return ratchetKey && bitKey ? `${ratchetKey}|bit|${bitKey}` : null;
  }
  if (type === "blade-ratchet-bit") {
    return bladeKey && ratchetKey && bitKey
      ? `${bladeKey}|ratchet|${ratchetKey}|bit|${bitKey}`
      : null;
  }
  return null;
}

/** ブレード等の指定された構成を両ベイで照合し、左右が逆の投稿も揃えます。 */
export function getMatchingServerEvents(
  batches: readonly BattleAnalysisBatch[],
  leftBey: BeyDefinition,
  rightBey: BeyDefinition,
  parts: PartsData,
  type: BeyFeatureType,
): BattleEvent[] {
  const leftKey = analysisFeatureKey(leftBey, type, parts);
  const rightKey = analysisFeatureKey(rightBey, type, parts);
  if (!leftKey || !rightKey) {
    return [];
  }

  const matched: BattleEvent[] = [];
  for (const batch of batches) {
    const batchLeftKey = analysisFeatureKey(batch["left-bey"], type, parts);
    const batchRightKey = analysisFeatureKey(batch["right-bey"], type, parts);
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

/** 送信前の自分の予測と、送信済みのサーバー記録との差を7分類で比較します。 */
export function compareBattleFeatures(
  events: readonly BattleEvent[],
  batches: readonly BattleAnalysisBatch[],
  leftBey: BeyDefinition,
  rightBey: BeyDefinition,
  parts: PartsData,
  targetPoints: number,
): FeatureComparison[] {
  const ownRate = calculateFirstToNWinRate(events, targetPoints);
  return ANALYSIS_FEATURE_TYPES.map((type) => {
    const referenceEvents = getMatchingServerEvents(batches, leftBey, rightBey, parts, type);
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

/** ブレード・ラチェット・ビットの役割が揃うか、一体型パーツも考慮して検査します。 */
export function validateAnalysisBey(bey: BeyDefinition, parts: PartsData): boolean {
  const selectedParts = bey.parts.map((id) => parts.parts.find((part) => part["part-id"] === id));
  const hasInvalidPart = selectedParts.some((part) => !part || !part.enabled);
  if (hasInvalidPart) {
    return false;
  }
  const typeIds = selectedParts.map((part) => part?.["type-id"] ?? "");
  const hasDuplicateType = new Set(typeIds).size !== typeIds.length;

  // LRのような一体型はラチェットとビットの両方の役割を持ちます。
  const bladeTypes: string[] = [
    STATISTICS_PART_TYPE_IDS.blade,
    STATISTICS_PART_TYPE_IDS.ratchetBlade,
    STATISTICS_PART_TYPE_IDS.mainBlade,
    STATISTICS_PART_TYPE_IDS.metalBlade,
  ];
  const ratchetTypes: string[] = [
    STATISTICS_PART_TYPE_IDS.ratchet,
    STATISTICS_PART_TYPE_IDS.ratchetBlade,
    STATISTICS_PART_TYPE_IDS.ratchetBit,
  ];
  const bitTypes: string[] = [
    STATISTICS_PART_TYPE_IDS.bit,
    STATISTICS_PART_TYPE_IDS.ratchetBit,
  ];
  const bladeCount = typeIds.filter((id) => bladeTypes.includes(id)).length;
  const ratchetCount = typeIds.filter((id) => ratchetTypes.includes(id)).length;
  const bitCount = typeIds.filter((id) => bitTypes.includes(id)).length;
  const hasFullConfiguration = bladeCount === 1 && ratchetCount === 1 && bitCount === 1;
  return !hasDuplicateType && hasFullConfiguration;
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
