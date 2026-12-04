export const APP_NAME = "BEYRate";
export const PSEUDO_EMAIL_DOMAIN = "rate-sen.invalid";
export { ANONYMOUS_DISPLAY_PREFIX } from "./public-player-name.mjs";

export { INITIAL_RATING, INITIAL_DEVIATION, INITIAL_VOLATILITY } from "./initial-rating-state.mjs";
export const VOLATILITY_TAU = 0.5;
export const CONVERGENCE_EPSILON = 0.000001;
export const RATING_SCALE = 173.7178;
export const MAX_DEVIATION = 350;

export const MIN_PARTICIPANTS = 2;
export const MAX_PRELIMINARY_LEAGUES = 3;
export const MAX_TOURNAMENT_ONLY_PARTICIPANTS = 32;
export const DEFAULT_PRELIMINARY_MATCH_COUNT = 6;
export const PRELIMINARY_GROUPS = ["A", "B", "C"] as const;

export const PRELIMINARY_ROUND = "予選総当たり";
export const ZERO_ROUND = "0回戦";
export const ROUND_OF_32 = "ベスト32";
export const ROUND_OF_16 = "ベスト16";
export const QUARTERFINAL_ROUND = "準々決勝";
export const SEMIFINAL_ROUND = "準決勝";
export const FINAL_ROUND = "決勝";
export const THIRD_PLACE_ROUND = "3位決定戦";
export const MAX_MATCH_SCORE = 10;

export const FINAL_ROUNDS = [
  ZERO_ROUND,
  ROUND_OF_32,
  ROUND_OF_16,
  QUARTERFINAL_ROUND,
  SEMIFINAL_ROUND,
  FINAL_ROUND,
  THIRD_PLACE_ROUND,
] as const;


export { STATISTICS_REGISTERED_BEY_COUNT as TOURNAMENT_BEY_COUNT } from "./statistics-input.mjs";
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


export const STATISTICS_PART_TYPE_IDS = {
  lockChip: "Lo",
  overBlade: "OvBl",
  metalBlade: "MeBl",
  mainBlade: "MaBl",
  assistBlade: "AsBl",
  blade: "Bl",
  ratchetBlade: "RaBl",
  ratchet: "Ra",
  ratchetBit: "RaBi",
  bit: "Bi",
} as const;

export const SPECIAL_LOCK_CHIP_NAMES = ["ワルキューレ", "エンペラー"] as const;
