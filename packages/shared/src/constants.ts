// 共通定数の既存公開入口。業務分野ごとの値は専用モジュールから参照します。
export const APP_NAME = "BEYRate";
export const PSEUDO_EMAIL_DOMAIN = "rate-sen.invalid";
export { ANONYMOUS_DISPLAY_PREFIX } from "./public-player-name.mjs";

export {
  INITIAL_RATING, INITIAL_DEVIATION, INITIAL_VOLATILITY, VOLATILITY_TAU,
  CONVERGENCE_EPSILON, RATING_SCALE, MAX_DEVIATION,
} from "./constants/rating";
export {
  MIN_PARTICIPANTS, MAX_PRELIMINARY_LEAGUES, MAX_TOURNAMENT_ONLY_PARTICIPANTS,
  DEFAULT_PRELIMINARY_MATCH_COUNT, PRELIMINARY_GROUPS, PRELIMINARY_ROUND,
  ZERO_ROUND, ROUND_OF_32, ROUND_OF_16, QUARTERFINAL_ROUND, SEMIFINAL_ROUND,
  FINAL_ROUND, THIRD_PLACE_ROUND, MAX_MATCH_SCORE, FINAL_ROUNDS,
} from "./constants/tournament";
export { TOURNAMENT_BEY_COUNT, STATISTICS_PART_TYPE_IDS, SPECIAL_LOCK_CHIP_NAMES } from "./constants/parts";

export const PRIVATE_DATA_KEY_DOCUMENT_ID = "private-data";
export const DEFAULT_PRIVATE_DATA_KEY_ID = "private-v1";

export const STATIC_DATA_PATHS = {
  players: "/data/players.json",
  parts: "/data/parts.json",
  ratingState: "/data/rating-state.json",
  tournamentIndex: "/data/tournaments/index.json",
  notices: "/data/notices.json",
  statistics: "/data/statistics.json",
} as const;
