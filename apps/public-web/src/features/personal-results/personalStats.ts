import { restoreMatchRatingContributions } from "@core/glicko2";
import type { PublicDataBundle } from "../../lib/publicData";
import type {
  LoadedPersonalData,
  LoadedTournamentData,
  PersonalMatchRow,
  PersonalMatchSummary,
  PersonalOverview,
  PersonalPartUsageRow,
  PersonalRatingHistoryRow,
  PersonalRecordSummary,
  PersonalStanding,
} from "./types";

function percentage(wins: number, matches: number): number {
  return matches ? Math.round((wins / matches) * 1000) / 10 : 0;
}

function recordSummary(rows: PersonalMatchRow[]): PersonalRecordSummary {
  const wins = rows.filter((row) => row.isWin).length;
  return {
    matches: rows.length,
    wins,
    losses: rows.length - wins,
    "win-rate": percentage(wins, rows.length),
  };
}

/** 本人が参加した大会データから、本人の完了済み対戦だけを抽出します。 */
export function buildPersonalMatchRows(personalData: LoadedPersonalData): PersonalMatchRow[] {
  const rows: PersonalMatchRow[] = [];

  for (const tournament of personalData.tournaments) {
    for (const match of tournament.publicData.matches) {
      const isPlayer1 = match["player-1-id"] === personalData.playerId;
      const isPlayer2 = match["player-2-id"] === personalData.playerId;
      if (!isPlayer1 && !isPlayer2) {
        continue;
      }

      const score = tournament.privateData.results[match["match-id"]];
      if (!score) {
        continue;
      }

      const opponentId = isPlayer1 ? match["player-2-id"] : match["player-1-id"];
      const ownScore = isPlayer1 ? score[0] : score[1];
      const opponentScore = isPlayer1 ? score[1] : score[0];
      // 新形式では対象試合の両選手だけを復元し、旧形式は保存済みの値を使用します。
      const basis = tournament.privateData["match-rating-basis"];
      const matchId = match["match-id"];
      let matchRatingChanges = tournament.privateData["rating-changes-by-match"]?.[matchId] ?? {};
      const own = basis?.[personalData.playerId];
      const opponent = basis?.[opponentId];
      const canRestore = !!own && !!opponent && !match["is-forfeit"];
      if (canRestore) {
        const isPlayer1Winner = score[0] > score[1];
        const ownWon = isPlayer1 ? isPlayer1Winner : !isPlayer1Winner;
        // 同点時も既存計算の勝者判定（選手2）に合わせます。
        const ownChanges = restoreMatchRatingContributions(own["rating-before"], own["contribution-deviation"], [{
          "match-id": matchId, "opponent-id": opponentId,
          "opponent-rating": opponent["rating-before"], "opponent-deviation": opponent["deviation-before"],
          score: ownWon ? 1 : 0,
        }]);
        const opponentChanges = restoreMatchRatingContributions(opponent["rating-before"], opponent["contribution-deviation"], [{
          "match-id": matchId, "opponent-id": personalData.playerId,
          "opponent-rating": own["rating-before"], "opponent-deviation": own["deviation-before"],
          score: ownWon ? 0 : 1,
        }]);
        // 復号済み原本を変更せず、表示値だけを生成します。
        // 旧形式の保存精度（小数第1位）に合わせ、表示や集計の値を維持します。
        matchRatingChanges = {
          [personalData.playerId]: Math.round(ownChanges[matchId] * 10) / 10,
          [opponentId]: Math.round(opponentChanges[matchId] * 10) / 10,
        };
      }

      rows.push({
        tournamentId: tournament.index["tournament-id"],
        heldOn: tournament.index["held-on"],
        matchId: match["match-id"],
        matchOrder: match["match-order"],
        opponentId,
        ownScore,
        opponentScore,
        ownRatingChange: matchRatingChanges[personalData.playerId] ?? null,
        opponentRatingChange: matchRatingChanges[opponentId] ?? null,
        isWin: ownScore > opponentScore,
        phase: match.phase,
        phaseLabel: match.phase === "qualifying"
          ? `${match.group}グループ・予選`
          : match.round,
      });
    }
  }

  return rows.sort((left, right) => {
    return right.heldOn.localeCompare(left.heldOn)
      || left.matchOrder - right.matchOrder;
  });
}

/** 通算・予選・決勝・直近10試合と得失点をまとめます。 */
export function summarizePersonalMatches(rows: PersonalMatchRow[]): PersonalMatchSummary {
  const qualifyingRows = rows.filter((row) => row.phase === "qualifying");
  const finalRows = rows.filter((row) => row.phase === "final");
  const recentRows = [...rows]
    .sort((left, right) => {
      return right.heldOn.localeCompare(left.heldOn)
        || right.matchOrder - left.matchOrder;
    })
    .slice(0, 10);

  const total = recordSummary(rows);
  const pointsFor = rows.reduce((sum, row) => sum + row.ownScore, 0);
  const pointsAgainst = rows.reduce((sum, row) => sum + row.opponentScore, 0);

  return {
    ...total,
    qualifying: recordSummary(qualifyingRows),
    final: recordSummary(finalRows),
    recent: recordSummary(recentRows),
    "points-for": pointsFor,
    "points-against": pointsAgainst,
    "point-difference": pointsFor - pointsAgainst,
  };
}

/** ランキング画面と同じ競技順位方式で本人の現在順位を求めます。 */
export function findPersonalStanding(
  ranking: PublicDataBundle["ranking"],
  playerId: string,
): PersonalStanding | null {
  let previousRating: number | null = null;
  let previousRank = 0;

  for (const [index, entry] of ranking.entries()) {
    const rank = previousRating === entry.rating ? previousRank : index + 1;
    previousRating = entry.rating;
    previousRank = rank;

    if (entry["player-id"] === playerId) {
      return {
        rank,
        rating: entry.rating,
        "rating-change": entry["rating-change"],
      };
    }
  }

  return null;
}

/** 各大会終了時の本人レートと大会順位を新しい順で返します。 */
export function buildPersonalRatingHistory(
  tournaments: LoadedTournamentData[],
  playerId: string,
): PersonalRatingHistoryRow[] {
  return [...tournaments]
    .sort((left, right) => right.index["held-on"].localeCompare(left.index["held-on"]))
    .flatMap((tournament) => {
      const rating = tournament.publicData.ratings.find((entry) => entry["player-id"] === playerId);
      if (!rating) {
        return [];
      }

      const placementIndex = tournament.publicData["placement-player-ids"].indexOf(playerId);
      return [{
        tournamentId: tournament.index["tournament-id"],
        tournamentName: tournament.index["tournament-name"],
        heldOn: tournament.index["held-on"],
        rating: rating.rating,
        ratingChange: rating["rating-change"],
        placement: placementIndex >= 0 ? placementIndex + 1 : null,
      }];
    });
}

/**
 * 既存実装は参加大会の全参加者ベイを数えていたため、
 * v5.8.0から本人の登録ベイだけを集計します。
 */
export function buildOwnPartUsage(
  tournaments: LoadedTournamentData[],
  playerId: string,
): PersonalPartUsageRow[] {
  let totalBeys = 0;
  const countByPart = new Map<string, number>();

  for (const tournament of tournaments) {
    const ownBeys = tournament.privateData["bey-entries"][playerId] ?? [];
    for (const bey of ownBeys) {
      totalBeys += 1;
      for (const partId of bey.parts) {
        countByPart.set(partId, (countByPart.get(partId) ?? 0) + 1);
      }
    }
  }

  return [...countByPart.entries()]
    .map(([partId, count]) => ({
      partId,
      count,
      rate: totalBeys ? Math.round((count / totalBeys) * 1000) / 10 : 0,
    }))
    .sort((left, right) => right.count - left.count || left.partId.localeCompare(right.partId));
}

export function buildPersonalOverview(
  publicData: PublicDataBundle,
  personalData: LoadedPersonalData,
  ratingHistory: PersonalRatingHistoryRow[],
): PersonalOverview {
  const standing = findPersonalStanding(publicData.ranking, personalData.playerId);
  const historicalRatings = ratingHistory.map((row) => row.rating);
  if (standing) {
    historicalRatings.push(standing.rating);
  }

  return {
    standing,
    "peak-rating": historicalRatings.length ? Math.max(...historicalRatings) : null,
    "tournament-count": personalData.tournaments.length,
  };
}
