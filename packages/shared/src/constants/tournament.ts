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
