import type {
  ThreeBeyOpponentRanking,
  ThreeBeyOrderAnalysis,
  ThreeBeyStrategyComparison,
} from "./types";

/**
 * 出し順の比較で使うキーです。
 * 3ベイ番号の配列をそのまま結合し、同じ順序をまとめて扱います。
 */
function orderKey(order: readonly number[]): string {
  return order.join("-");
}

/**
 * 全出し順の勝率表だけから、相手の戦略別シナリオを計算します。
 * 相手の「最適解」は、自分が全出し順を均等に選んだ場合の勝率を最小化する順序です。
 * 上位mの相手順は均等に選択されると仮定します。
 */
export function compareThreeBeyStrategies(
  analysis: ThreeBeyOrderAnalysis,
  requestedOpponentCount: number,
): ThreeBeyStrategyComparison | null {
  const ownRankings = analysis["own-rankings"];
  const rows = analysis["all-rows"];
  if (!ownRankings.length || !rows.length) {
    return null;
  }

  const ownCount = ownRankings.length;
  const opponentGroups = new Map<string, {
    order: number[];
    sum: number;
    count: number;
  }>();

  // 相手がある順番で固定した場合の、自分ランダム時の平均勝率を集計します。
  for (const row of rows) {
    const key = orderKey(row["opponent-order"]);
    const group = opponentGroups.get(key);
    if (group) {
      group.sum += row["own-win-rate"];
      group.count += 1;
      continue;
    }
    opponentGroups.set(key, {
      order: row["opponent-order"],
      sum: row["own-win-rate"],
      count: 1,
    });
  }

  const opponentRankings: ThreeBeyOpponentRanking[] = [...opponentGroups.values()]
    .filter((group) => group.count === ownCount)
    .map((group) => ({
      "opponent-order": group.order,
      "average-own-win-rate": group.sum / group.count,
    }))
    .sort((left, right) => {
      const rateDifference = left["average-own-win-rate"] - right["average-own-win-rate"];
      return rateDifference || orderKey(left["opponent-order"]).localeCompare(
        orderKey(right["opponent-order"]),
      );
    });

  const hasCompleteMatrix = opponentRankings.length === ownCount
    && rows.length === ownCount * ownCount;
  if (!hasCompleteMatrix) {
    return null;
  }

  const opponentCount = Math.min(
    opponentRankings.length,
    Math.max(1, Math.trunc(requestedOpponentCount) || 1),
  );
  const topOpponentKeys = new Set(
    opponentRankings.slice(0, opponentCount).map((entry) => orderKey(entry["opponent-order"])),
  );
  const ownTotals = new Map<string, { total: number; count: number }>();

  // 相手上位m通りに対する、各自分順序の期待勝率を求めます。
  for (const row of rows) {
    const isTopOpponentOrder = topOpponentKeys.has(orderKey(row["opponent-order"]));
    if (!isTopOpponentOrder) {
      continue;
    }
    const key = orderKey(row["own-order"]);
    const current = ownTotals.get(key) ?? { total: 0, count: 0 };
    current.total += row["own-win-rate"];
    current.count += 1;
    ownTotals.set(key, current);
  }

  let bestOwnOrder: number[] = [];
  let bestOwnRate = -Infinity;
  for (const entry of ownRankings) {
    const total = ownTotals.get(orderKey(entry["own-order"]));
    if (!total || total.count !== opponentCount) {
      return null;
    }
    const rate = total.total / opponentCount;
    if (rate > bestOwnRate) {
      bestOwnRate = rate;
      bestOwnOrder = entry["own-order"];
    }
  }

  return {
    "own-optimal-vs-random": {
      "own-order": ownRankings[0]["own-order"],
      "own-win-rate": ownRankings[0]["average-win-rate"],
    },
    "random-vs-opponent-optimal": {
      "opponent-order": opponentRankings[0]["opponent-order"],
      "own-win-rate": opponentRankings[0]["average-own-win-rate"],
    },
    "own-optimal-vs-opponent-top": {
      "opponent-count": opponentCount,
      "own-order": bestOwnOrder,
      "own-win-rate": bestOwnRate,
    },
    "opponent-rankings": opponentRankings,
  };
}
