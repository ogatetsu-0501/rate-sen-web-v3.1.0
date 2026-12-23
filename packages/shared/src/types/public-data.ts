import type { MatchRatingBasis } from "./rating";
import type {
  FinalsAdvanceCounts,
  FinalsAdvanceMode,
  PreliminaryGroupName,
  PreliminaryLeagueCount,
  PreliminaryMatchCountsByLeagueSize,
  PublicTournamentRating,
  RoundName,
  TournamentBeyEntries,
  TournamentFormat,
} from "./tournament";

export interface EncryptedPayload {
  "key-id": string;
  iv: string;
  ciphertext: string;
}

export interface PublicPlayerEntry {
  "player-id": string;
  "public-name": string;
  "is-active": boolean;
}

export interface PublicPlayersData {
  version: number;
  "generated-at": string;
  players: PublicPlayerEntry[];
}

export interface PublicTournamentIndexEntry {
  "created-by-uid"?: string;
  "owner-uid"?: string;
  "manager-uids"?: string[];
  "tournament-id": string;
  "tournament-name": string;
  "held-on": string;
  month: string;
  "participant-ids": string[];
  "top-four": string[];
  /** Cloudflare版（v2）で使用する大会ごとの公開JSONパスです。 */
  "asset-path"?: string;
}

export interface PublicTournamentIndexData {
  version: number;
  /** 大会リビジョンとは独立したCloudflareの公開リビジョンです。 */
  "publish-revision"?: number;
  "player-id-floor"?: number;
  "generated-at": string;
  tournaments: PublicTournamentIndexEntry[];
}

interface PublicMatchEntry {
  "match-id": string;
  "player-1-id": string;
  "player-2-id": string;
  phase: "qualifying" | "final";
  group: PreliminaryGroupName | "";
  round: RoundName;
  "match-order": number;
  "is-forfeit": boolean;
}

export interface MonthlyTournamentEntry {
  "created-by-uid"?: string;
  "owner-uid"?: string;
  "manager-uids"?: string[];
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
  "finals-advance-mode": FinalsAdvanceMode;
  "finals-advance-counts"?: FinalsAdvanceCounts;
  "finals-third-place-match"?: boolean;
  "collect-bey-data"?: boolean;
  "preliminary-groups": Partial<Record<PreliminaryGroupName, string[]>>;
  "group-janken-orders": Partial<Record<PreliminaryGroupName, string[]>>;
  "confirmed-preliminary-rankings": Partial<Record<PreliminaryGroupName, string[]>>;
  "preliminary-finalized-at": string;
  "placement-player-ids": string[];
  matches: PublicMatchEntry[];
  ratings: PublicTournamentRating[];
  "finalized-at": string;
  "created-at": string;
  "updated-at": string;
  revision: number;
}

/** Cloudflare版の大会ごとの公開データと暗号化済み詳細データです。 */
export interface PublicTournamentAssetV2 {
  version: 2;
  "tournament-id": string;
  "tournament-name": string;
  "held-on": string;
  revision: number;
  "public-data": MonthlyTournamentEntry;
  "private-data": EncryptedPayload;
}

// 新規Static Assetsに管理用属性を含めない。旧月別／一覧の読取型は互換維持。
type AdminTournamentMetadata =
  "created-by-uid" | "owner-uid" | "manager-uids" | "grants-next-placement-rating-protection";
type WithoutAdminTournamentMetadata<Value> =
  Omit<Value, AdminTournamentMetadata> & { [Key in AdminTournamentMetadata]?: never };

export type StaticPublicTournamentIndexEntry = WithoutAdminTournamentMetadata<PublicTournamentIndexEntry>;
export type StaticPublicTournamentAssetV2 = Omit<PublicTournamentAssetV2, "public-data"> & {
  "public-data": WithoutAdminTournamentMetadata<MonthlyTournamentEntry>;
};

export interface MonthlyTournamentPrivateEntry {
  /** 新形式では管理者UIDを暗号化領域へ保存します。 */
  "created-by-uid"?: string;
  "owner-uid"?: string;
  "manager-uids"?: string[];
  results: Record<string, [number, number]>;
  "bey-entries": TournamentBeyEntries;
  "rating-changes-by-match"?: Record<string, Record<string, number>>;
  "match-rating-basis"?: Record<string, MatchRatingBasis>;
  "grants-next-placement-rating-protection"?: boolean;
}

export interface MonthlyTournamentPrivateData {
  tournaments: Record<string, MonthlyTournamentPrivateEntry>;
}

export interface MonthlyTournamentData {
  version: number;
  month: string;
  "generated-at": string;
  tournaments: Record<string, MonthlyTournamentEntry>;
  "private-data": EncryptedPayload;
}

export interface StaticDataFiles {
  [path: string]: string;
}
