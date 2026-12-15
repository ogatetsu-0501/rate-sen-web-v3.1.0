// 大会別・月別・累計のカスタム統計に指定できる表示件数の範囲。
export const MIN_STATISTICS_TOP_LIMIT = 1;
export const MAX_STATISTICS_TOP_LIMIT = 100;

/**
 * 大会の生試合を、統計計算に必要な参加者単位の勝敗・ベイ登録へ圧縮します。
 * パーツマスターに依存しないため、パーツ追加・修正後にも再集計できます。
 */
export const STATISTICS_REGISTERED_BEY_COUNT = 3;

/**
 * @param {{ tournament: import("./types").TournamentRecord, matches: readonly import("./types").MatchRecord[] }} bundle
 * @param {number} [beyCount]
 * @returns {import("./types").TournamentStatisticsInput}
 */
export function collectTournamentStatisticsInput(bundle, beyCount = STATISTICS_REGISTERED_BEY_COUNT) {
  const tournament = bundle.tournament;
  const isCollected = tournament["collect-bey-data"] !== false;
  const entries = [];
  let matchCount = 0;
  /** @type {Map<string, { wins: number, losses: number }>} */
  const results = new Map();
  if (isCollected) {
    // 確定済みで引き分けではない試合だけを集計します。
    for (const match of bundle.matches) {
      const leftScore = match["player-1-score"];
      const rightScore = match["player-2-score"];
      const isCompleted = match.status === "completed"
        && typeof leftScore === "number" && Number.isFinite(leftScore)
        && typeof rightScore === "number" && Number.isFinite(rightScore) && leftScore !== rightScore;
      if (!isCompleted) continue;
      matchCount++;
      const leftId = match["player-1-management-id"];
      const rightId = match["player-2-management-id"];
      /** @type {[string, boolean][]} */
      const outcomes = [[leftId, leftScore > rightScore], [rightId, !(leftScore > rightScore)]];
      for (const [id, isWinner] of outcomes) {
        const result = results.get(id) ?? { wins: 0, losses: 0 };
        if (isWinner) result.wins++;
        else result.losses++;
        results.set(id, result);
      }
    }
    // 3ベイの登録が揃った参加者のみを採用率の母数に含めます。
    for (const id of tournament["participant-ids"]) {
      const beys = tournament["bey-entries"]?.[id];
      const isComplete = Array.isArray(beys) && beys.length === beyCount
        && beys.every(bey => !!bey.parts.length);
      if (!isComplete) continue;
      entries.push({
        key: tournament["tournament-id"] + ":" + id,
        beys,
        result: results.get(id) ?? { wins: 0, losses: 0 },
      });
    }
  }
  return {
    version: 1,
    "tournament-id": tournament["tournament-id"],
    "tournament-name": tournament["tournament-name"],
    "held-on": tournament["held-on"],
    "created-at": tournament["created-at"],
    "finalized-at": tournament["finalized-at"],
    revision: tournament.revision,
    "participant-entry-count": isCollected ? tournament["participant-ids"].length : 0,
    "match-count": matchCount,
    entries,
  };
}
