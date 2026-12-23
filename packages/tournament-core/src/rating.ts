import { MAX_DEVIATION, RATING_SCALE } from "@shared/constants";
import type {
  MatchRecord,
  MatchRatingBasis,
  PlayerRecord,
  PlayerTournamentRating,
  PublicTournamentRating,
  RatingCalculation,
  RatingState,
  TournamentRecord,
  TournamentRatingResult,
} from "@shared/types";
import { createInitialRatingState, updateRating } from "./glicko2";
import type { OpponentResult } from "./glicko2";
import { MILLISECONDS_PER_DAY } from "./ratingTimeUnits";

/** 大会日が2027年3月31日までは従来のシーズン方式、同年4月1日以降は4月始まりのシーズン方式を適用します。 */
const FIRST_APRIL_SEASON = "2027-04-01";
const INACTIVITY_PERIOD_DAYS = 30;
const MONTHLY_RD_MULTIPLIER = 0.8;

function ratingSeason(heldOn: string): string {
  if (heldOn < FIRST_APRIL_SEASON) {
    return "legacy";
  }
  const year = Number(heldOn.slice(0, 4));
  const month = Number(heldOn.slice(5, 7));
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-04`;
}

/**
 * 最終参加からの経過日数で、月単位のRD不確実性を次の参加直前に反映します。
 * 大会数に依存しないため、遠方での大会開催に影響されません。
 */
export function applyInactivityDeviation(state: RatingState, elapsedDays: number): RatingState {
  const periods = Math.max(0, elapsedDays) / INACTIVITY_PERIOD_DAYS;
  const increase = RATING_SCALE * state.volatility * MONTHLY_RD_MULTIPLIER;
  const nextDeviation = Math.sqrt(state.deviation ** 2 + periods * increase ** 2);
  return { ...state, deviation: Math.min(nextDeviation, MAX_DEVIATION) };
}

export interface TournamentWithMatches {
  tournament: TournamentRecord;
  matches: MatchRecord[];
}

interface TournamentRatingPeriodResult {
  "next-states": Record<string, RatingState>;
  "tournament-result": TournamentRatingResult;
  "public-ratings": PublicTournamentRating[];
}

function copyState(state: RatingState): RatingState {
  return { ...state };
}

function winnerId(match: MatchRecord): string {
  const player1Score = match["player-1-score"] ?? 0;
  const player2Score = match["player-2-score"] ?? 0;
  return player1Score > player2Score
    ? match["player-1-management-id"]
    : match["player-2-management-id"];
}

function opponentIdFor(match: MatchRecord, playerId: string): string {
  if (match["player-1-management-id"] === playerId) {
    return match["player-2-management-id"];
  }
  return match["player-1-management-id"];
}

function buildResultsForPlayer(
  playerId: string,
  matches: MatchRecord[],
  periodStates: Record<string, RatingState>,
): OpponentResult[] {
  const results: OpponentResult[] = [];
  for (const match of matches) {
    const isTargetMatch = match["player-1-management-id"] === playerId
      || match["player-2-management-id"] === playerId;
    const isRatedMatch = isTargetMatch
      && match.status === "completed"
      && !match["is-forfeit"];
    if (!isRatedMatch) {
      continue;
    }

    const opponentId = opponentIdFor(match, playerId);
    const opponentState = periodStates[opponentId];
    if (!opponentState) {
      continue;
    }
    results.push({
      "match-id": match["match-id"],
      "opponent-id": opponentId,
      "opponent-rating": opponentState.rating,
      "opponent-deviation": opponentState.deviation,
      score: winnerId(match) === playerId ? 1 : 0,
    });
  }
  return results;
}

function isPlayerRegisteredByTournament(
  player: PlayerRecord,
  tournament: TournamentRecord,
): boolean {
  const createdDate = player["created-at"].slice(0, 10);
  return !createdDate || createdDate <= tournament["held-on"];
}

/** 直前大会終了時点の状態から、指定した1大会だけレート期間を計算します。 */
export function calculateTournamentRatingPeriod(
  players: PlayerRecord[],
  tournament: TournamentRecord,
  matches: MatchRecord[],
  previousStates: Record<string, RatingState>,
): TournamentRatingPeriodResult {
  // 名簿にある選手だけを照会するため、未登録IDを先に除く必要はありません。
  const participantIds = new Set(tournament["participant-ids"]);
  const eligiblePlayers = players.filter((player) => {
    return isPlayerRegisteredByTournament(player, tournament)
      || participantIds.has(player["management-id"]);
  });

  const periodStates: Record<string, RatingState> = {};
  for (const player of eligiblePlayers) {
    const playerId = player["management-id"];
    periodStates[playerId] = copyState(previousStates[playerId] ?? createInitialRatingState());
  }

  const nextStates: Record<string, RatingState> = {};
  const playerRatings: Record<string, PlayerTournamentRating> = {};
  const publicRatings: PublicTournamentRating[] = [];

  for (const player of eligiblePlayers) {
    const playerId = player["management-id"];
    const beforeState = periodStates[playerId];
    const isParticipant = participantIds.has(playerId);
    const opponentResults = isParticipant
      ? buildResultsForPlayer(playerId, matches, periodStates)
      : [];
    const update = updateRating(beforeState, opponentResults);
    // 欠席回数はレート・RD計算に使用しないため、新しい状態へ引き継ぎません。
    const afterState = update.state;
    nextStates[playerId] = afterState;

    const ratingChange = afterState.rating - beforeState.rating;
    publicRatings.push({
      "player-id": playerId,
      rating: Math.round(afterState.rating * 10) / 10,
      "rating-change": Math.round(ratingChange * 10) / 10,
    });

    if (isParticipant) {
      playerRatings[playerId] = {
        "management-id": playerId,
        before: copyState(beforeState),
        after: copyState(afterState),
        "rating-change": ratingChange,
        "match-rating-changes": update["rating-contributions"],
        "contribution-deviation": update["contribution-deviation"],
      };
    }
  }

  return {
    "next-states": nextStates,
    "tournament-result": {
      "tournament-id": tournament["tournament-id"],
      players: playerRatings,
    },
    "public-ratings": publicRatings.sort((left, right) => {
      return right.rating - left.rating || left["player-id"].localeCompare(right["player-id"]);
    }),
  };
}

/** 全確定大会を開催順に処理し、現在レート・大会別結果・各大会終了時スナップショットを再計算します。 */
export function recalculateRatings(
  players: PlayerRecord[],
  tournamentsWithMatches: TournamentWithMatches[],
): RatingCalculation {
  const finalizedTournaments = tournamentsWithMatches
    .filter(({ tournament }) => !!tournament["finalized-at"])
    .sort((left, right) => {
      const heldOnDifference = left.tournament["held-on"].localeCompare(
        right.tournament["held-on"],
      );
      const createdDifference = left.tournament["created-at"].localeCompare(
        right.tournament["created-at"],
      );
      const finalizedDifference = left.tournament["finalized-at"].localeCompare(
        right.tournament["finalized-at"],
      );
      return heldOnDifference || createdDifference || finalizedDifference
        || left.tournament["tournament-id"].localeCompare(right.tournament["tournament-id"]);
    });

  let states: Record<string, RatingState> = {};
  let activeSeason = "";
  const lastParticipationByPlayer = new Map<string, string>();
  const tournamentResults: RatingCalculation["tournament-results"] = {};
  const snapshots: RatingCalculation["snapshots"] = {};
  const publicRatingsByTournament: Record<string, PublicTournamentRating[]> = {};

  for (const { tournament, matches } of finalizedTournaments) {
    const nextSeason = ratingSeason(tournament["held-on"]);
    const isNewSeason = activeSeason !== nextSeason;
    if (isNewSeason) {
      // 2027/4/1以降、4月をまたいだ最初の大会だけ初期状態へ戻します。
      // 1年に1度だけ、登録済み選手を初期レートへ戻します。
      // 大会ごとのGlicko-2計算は引き続き参加者に限定します。
      states = nextSeason === "legacy"
        ? {}
        : Object.fromEntries(players
          .filter((player) => player["created-at"].slice(0, 10) <= tournament["held-on"])
          .map((player) => [player["management-id"], createInitialRatingState()]));
      activeSeason = nextSeason;
      lastParticipationByPlayer.clear();
    }

    const isMonthlySeason = nextSeason !== "legacy";
    let result: TournamentRatingPeriodResult;
    if (isMonthlySeason) {
      // 新シーズンでは参加者だけを計算し、他の選手の状態を保持します。
      const participatingIds = new Set(tournament["participant-ids"]);
      const participants = players.filter((player) => participatingIds.has(player["management-id"]));
      const participantStates: Record<string, RatingState> = {};
      for (const player of participants) {
        const playerId = player["management-id"];
        const previous = states[playerId] ?? createInitialRatingState();
        const previousDate = lastParticipationByPlayer.get(playerId);
        const elapsedDays = previousDate
          ? (Date.parse(tournament["held-on"] + "T00:00:00Z")
            - Date.parse(previousDate + "T00:00:00Z")) / MILLISECONDS_PER_DAY
          : 0;
        participantStates[playerId] = applyInactivityDeviation(previous, elapsedDays);
      }
      result = calculateTournamentRatingPeriod(participants, tournament, matches, participantStates);
      Object.assign(states, result["next-states"]);
      for (const playerId of participatingIds) {
        lastParticipationByPlayer.set(playerId, tournament["held-on"]);
      }
    } else {
      // 2026年度以前の計算方法は変更せず、公開済みランキングを維持します。
      result = calculateTournamentRatingPeriod(players, tournament, matches, states);
      states = result["next-states"];
    }
    tournamentResults[tournament["tournament-id"]] = result["tournament-result"];
    publicRatingsByTournament[tournament["tournament-id"]] = result["public-ratings"];
    snapshots[tournament["tournament-id"]] = Object.fromEntries(
      Object.entries(states).map(([playerId, state]) => [playerId, copyState(state)]),
    );
  }

  return {
    "current-states": states,
    "tournament-results": tournamentResults,
    "public-ratings-by-tournament": publicRatingsByTournament,
    snapshots,
  };
}


/** 確定済み計算結果から復元用の数値だけを抽出します。旧データの不足値は推測しません。 */
export function buildMatchRatingBasis(result: TournamentRatingResult): Record<string, MatchRatingBasis> {
  return Object.fromEntries(Object.entries(result.players).map(([id, player]) => {
    const deviation = player["contribution-deviation"];
    const hasDeviation = typeof deviation === "number" && Number.isFinite(deviation) && deviation > 0;
    if (!hasDeviation) throw new Error("試合別レート変動の復元用RDが不足しています。");
    return [id, {
      "rating-before": player.before.rating,
      "deviation-before": player.before.deviation,
      "rating-after": player.after.rating,
      "contribution-deviation": deviation,
    }];
  }));
}

/** 大会別の計算結果から、試合ごとの変動を公開用の精度へ変換します。 */
export function privateRatingChangesByMatch(
  ratingResult: TournamentRatingResult | undefined,
): Record<string, Record<string, number>> {
  const byMatch: Record<string, Record<string, number>> = {};
  if (!ratingResult) {
    return byMatch;
  }

  for (const playerRating of Object.values(ratingResult.players)) {
    for (const [matchId, change] of Object.entries(playerRating["match-rating-changes"] ?? {})) {
      const matchChanges = byMatch[matchId] ?? {};
      matchChanges[playerRating["management-id"]] = Math.round(change * 10) / 10;
      byMatch[matchId] = matchChanges;
    }
  }
  return byMatch;
}
