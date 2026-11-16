import type {
  MatchRecord,
  PlayerRecord,
  PlayerTournamentRating,
  PublicTournamentRating,
  RatingCalculation,
  RatingState,
  TournamentRecord,
  TournamentRatingResult,
} from "@shared/types";
import {
  createInitialRatingState,
  type OpponentResult,
  updateRating,
} from "./glicko2";

/** 2027年4月以前は過去の公開レートを維持し、新シーズンだけ4月に切り替えます。 */
const FIRST_APRIL_SEASON = "2027-04-01";

function ratingSeason(heldOn: string): string {
  if (heldOn < FIRST_APRIL_SEASON) {
    return "legacy";
  }
  const year = Number(heldOn.slice(0, 4));
  const month = Number(heldOn.slice(5, 7));
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-04`;
}

export interface TournamentWithMatches {
  tournament: TournamentRecord;
  matches: MatchRecord[];
}

export interface TournamentRatingPeriodResult {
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
  const playersById = new Map(players.map((player) => [player["management-id"], player]));
  const participantIds = tournament["participant-ids"].filter((playerId) => playersById.has(playerId));
  const eligiblePlayers = players.filter((player) => {
    return isPlayerRegisteredByTournament(player, tournament)
      || participantIds.includes(player["management-id"]);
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
    const isParticipant = participantIds.includes(playerId);
    const opponentResults = isParticipant
      ? buildResultsForPlayer(playerId, matches, periodStates)
      : [];
    const update = updateRating(beforeState, opponentResults);
    const afterState: RatingState = {
      ...update.state,
      "absence-count": isParticipant ? 0 : beforeState["absence-count"] + 1,
    };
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
  const tournamentResults: RatingCalculation["tournament-results"] = {};
  const snapshots: RatingCalculation["snapshots"] = {};

  for (const { tournament, matches } of finalizedTournaments) {
    const nextSeason = ratingSeason(tournament["held-on"]);
    const isNewSeason = activeSeason !== nextSeason;
    if (isNewSeason) {
      // 2027/4/1以降、4月をまたいだ最初の大会だけ初期状態へ戻します。
      states = {};
      activeSeason = nextSeason;
    }
    const result = calculateTournamentRatingPeriod(players, tournament, matches, states);
    states = result["next-states"];
    tournamentResults[tournament["tournament-id"]] = result["tournament-result"];
    snapshots[tournament["tournament-id"]] = Object.fromEntries(
      Object.entries(states).map(([playerId, state]) => [playerId, copyState(state)]),
    );
  }

  return {
    "current-states": states,
    "tournament-results": tournamentResults,
    snapshots,
  };
}

