export const APP_NAME = "BEYRate";
export const PSEUDO_EMAIL_DOMAIN = "rate-sen.invalid";
export const ANONYMOUS_DISPLAY_NAME = "匿名";

export const INITIAL_RATING = 1500;
export const INITIAL_DEVIATION = 350;
export const INITIAL_VOLATILITY = 0.06;
export const VOLATILITY_TAU = 0.5;
export const CONVERGENCE_EPSILON = 0.000001;
export const RATING_SCALE = 173.7178;
export const MAX_DEVIATION = 350;

export const MIN_PARTICIPANTS = 4;
export const MAX_PARTICIPANTS = 24;
export const SINGLE_LEAGUE_MAX_PARTICIPANTS = 6;
export const TWO_LEAGUE_MAX_PARTICIPANTS = 12;
export const PRELIMINARY_GROUPS = ["A", "B", "C"] as const;

export const PRELIMINARY_ROUND = "予選総当たり";
export const ZERO_ROUND = "0回戦";
export const FIRST_ROUND = "1回戦";
export const QUARTERFINAL_ROUND = "準々決勝";
export const SEMIFINAL_ROUND = "準決勝";
export const FINAL_ROUND = "決勝";
export const THIRD_PLACE_ROUND = "3位決定戦";
export const MAX_MATCH_SCORE = 10;

export const FINAL_ROUNDS = [
  ZERO_ROUND,
  FIRST_ROUND,
  QUARTERFINAL_ROUND,
  SEMIFINAL_ROUND,
  FINAL_ROUND,
  THIRD_PLACE_ROUND,
] as const;

export const ROUND_OPTIONS = [PRELIMINARY_ROUND, ...FINAL_ROUNDS] as const;

export const TOURNAMENT_BEY_COUNT = 3;
export const PRIVATE_DATA_KEY_DOCUMENT_ID = "private-data";
export const DEFAULT_PRIVATE_DATA_KEY_ID = "private-v1";

export const STATIC_DATA_PATHS = {
  players: "/data/players.json",
  parts: "/data/parts.json",
  ratingState: "/data/rating-state.json",
  tournamentIndex: "/data/tournaments/index.json",
} as const;
