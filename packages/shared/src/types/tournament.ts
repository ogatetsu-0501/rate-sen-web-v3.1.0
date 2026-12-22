import type { FINAL_ROUNDS, PRELIMINARY_GROUPS, PRELIMINARY_ROUND } from "../constants/tournament";
import type { BeyDefinition } from "./masters";

export type PreliminaryGroupName = (typeof PRELIMINARY_GROUPS)[number];

export type PreliminaryLeagueCount = 1 | 2 | 3;

export type FinalsAdvanceMode = "standard" | "balanced";

export type TournamentFormat = "league-and-tournament" | "league-only" | "tournament-only";

export type PreliminaryMatchCountsByLeagueSize = Record<string, number>;

/** 各リーグから決勝へ進む人数。未指定の旧大会は従来の配置を使います。 */
export type FinalsAdvanceCounts = Partial<Record<PreliminaryGroupName, number>>;

export type FinalRoundName = (typeof FINAL_ROUNDS)[number];

export type RoundName = typeof PRELIMINARY_ROUND | FinalRoundName;

export type TournamentBeyEntries = Record<string, BeyDefinition[]>;

export interface PublicTournamentRating {
  "player-id": string;
  rating: number;
  "rating-change": number;
}

export interface TournamentRecord {
  /** 実際の登録者。履歴として保持し、主担当変更では書き換えません。 */
  "created-by-uid"?: string;
  /** スーパー管理者が変更できる主担当の管理者UID。旧大会では登録者を使います。 */
  "owner-uid"?: string;
  /** 共同主催として編集できる追加の管理者UID一覧です。 */
  "manager-uids"?: string[];
  "tournament-id": string;
  "tournament-name": string;
  "held-on": string;
  "participant-ids": string[];
  "tournament-format"?: TournamentFormat;
  "tournament-seed-player-ids"?: string[];
  /** レート優先方式の初戦枠。未設定の大会は従来の標準シード配置。 */
  "tournament-seed-slots"?: Array<string | null>;
  "preliminary-league-count": PreliminaryLeagueCount;
  "preliminary-match-count": number;
  "preliminary-match-counts-by-league-size"?: PreliminaryMatchCountsByLeagueSize;
  "grants-next-placement-rating-protection"?: boolean;
  "finals-advance-mode": FinalsAdvanceMode;
  "finals-advance-counts"?: FinalsAdvanceCounts;
  "finals-third-place-match"?: boolean;
  "collect-bey-data"?: boolean;
  "preliminary-groups": Partial<Record<PreliminaryGroupName, string[]>>;
  "group-janken-orders": Partial<Record<PreliminaryGroupName, string[]>>;
  "confirmed-preliminary-rankings": Partial<Record<PreliminaryGroupName, string[]>>;
  "preliminary-finalized-at": string;
  "placement-player-ids": string[];
  "bey-entries": TournamentBeyEntries;
  "public-ratings"?: PublicTournamentRating[];
  "finalized-at": string;
  "created-at": string;
  "updated-at": string;
  revision: number;
}

export interface MatchRecord {
  "match-id": string;
  "player-1-management-id": string;
  "player-2-management-id": string;
  "player-1-score": number | null;
  "player-2-score": number | null;
  "round-name": RoundName;
  "group-name": PreliminaryGroupName | "";
  "is-forfeit": boolean;
  "match-order": number;
  status: "pending" | "completed";
  "created-at": string;
  "updated-at": string;
}

export interface ScheduledMatch {
  "player-1-management-id": string;
  "player-2-management-id": string;
  "round-name": RoundName;
  "group-name": PreliminaryGroupName | "";
  "match-order": number;
}

/** 確定済みレート履歴の照合にだけ使用する大会要約。試合計算には使用しません。 */
export type RatingReplayPrefixTournament = Pick<TournamentRecord,
  "tournament-id" | "held-on" | "created-at" | "finalized-at" | "participant-ids" | "revision">;
