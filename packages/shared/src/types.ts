import type {
  FINAL_ROUNDS,
  PRELIMINARY_GROUPS,
  PRELIMINARY_ROUND,
} from "./constants";

export type PreliminaryGroupName = (typeof PRELIMINARY_GROUPS)[number];
export type PreliminaryLeagueCount = 1 | 2 | 3;
export type FinalsAdvanceMode = "standard" | "balanced";
export type TournamentFormat = "league-and-tournament" | "league-only" | "tournament-only";
export type PreliminaryMatchCountsByLeagueSize = Record<string, number>;
/** 各リーグから決勝へ進む人数。未指定の旧大会は従来の配置を使います。 */
export type FinalsAdvanceCounts = Partial<Record<PreliminaryGroupName, number>>;
export type FinalRoundName = (typeof FINAL_ROUNDS)[number];
export type RoundName = typeof PRELIMINARY_ROUND | FinalRoundName;

export interface BeyDefinition {
  parts: string[];
}

export type TournamentBeyEntries = Record<string, BeyDefinition[]>;

export interface EncryptedPayload {
  "key-id": string;
  iv: string;
  ciphertext: string;
}

/** 管理画面のアクセス権限。 */
export type WorkspaceRole = "admin" | "super-admin";

/** Firebase認証と管理者ロールから確定したアクセス情報です。 */
export interface WorkspaceAccess {
  uid: string;
  role: WorkspaceRole;
}

export interface ControlUserRecord {
  enabled: boolean;
  role?: WorkspaceRole;
}

export interface PlayerRecord {
  "created-by-uid"?: string;
  "management-id": string;
  "player-name": string;
  "is-anonymous": boolean;
  "login-id": string;
  "firebase-uid": string;
  "is-active": boolean;
  "is-rating-participant": boolean;
  "is-login-enabled": boolean;
  "created-at": string;
  "updated-at": string;
}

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

export interface RatingState {
  rating: number;
  deviation: number;
  volatility: number;
  /** 旧確定履歴の読取り互換用。新規計算・公開では保存しません。 */
  "absence-count"?: number;
  /** 直前の参加大会の開催日。手動リセット後は未設定に戻します。 */
  "last-participated-on"?: string;
}

export interface PlayerTournamentRating {
  "management-id": string;
  before: RatingState;
  after: RatingState;
  "rating-change": number;
  "match-rating-changes"?: Record<string, number>;
  /** 試合別変動の復元に使う上限適用前の終了RDです。 */
  "contribution-deviation"?: number;
}

export interface TournamentRatingResult {
  "tournament-id": string;
  players: Record<string, PlayerTournamentRating>;
}

/** 確定済み大会・手動リセットの直後の計算状態です。 */
export interface RatingReplayCheckpoint {
  "event-key": string;
  players: Record<string, RatingState>;
}

/** スーパー管理者のリセット操作を、開催日・登録時刻の順序上に記録します。 */
export interface RatingResetEvent {
  "reset-id": string;
  "held-on": string;
  "created-at": string;
}

/** 移行済み計算を保持するための順序付きチェックポイントです。 */
export interface RatingReplayHistory {
  version: 1;
  checkpoints: RatingReplayCheckpoint[];
  resets: RatingResetEvent[];
}

export interface RatingReplayResult extends RatingCalculation {
  history: RatingReplayHistory;
  "recalculated-tournament-ids": string[];
}

export interface RatingCalculation {
  "current-states": Record<string, RatingState>;
  "tournament-results": Record<string, TournamentRatingResult>;
  "public-ratings-by-tournament": Record<string, PublicTournamentRating[]>;
  snapshots: Record<string, Record<string, RatingState>>;
}

export interface RatingStateDocument {
  version: number;
  "last-tournament-id": string;
  "updated-at": string;
  players: Record<string, RatingState>;
}

export interface AccountRecord {
  "player-id": string;
  enabled: boolean;
  "updated-at": string;
}

export interface PrivateDataKeyDocument {
  "active-key-id": string;
  keys: Record<string, string>;
  "updated-at": string;
}

export interface PendingLoginCredential {
  "player-id": string;
  "login-id": string;
  password: string;
}

export interface PartCategory {
  "type-id": string;
  name: string;
  "sort-order": number;
  enabled: boolean;
  "next-part-number"?: number;
}

export interface PartEntry {
  "part-id": string;
  "type-id": string;
  "part-name-id": string;
  name: string;
  enabled: boolean;
}

export interface PartsData {
  version: number;
  "updated-at": string;
  categories: PartCategory[];
  parts: PartEntry[];
}


export interface NoticeEntry {
  "notice-id": string;
  "published-on": string;
  title: string;
  url: string;
  "created-at": string;
  "updated-at": string;
}

export interface NoticesData {
  version: number;
  "generated-at": string;
  notices: NoticeEntry[];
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
  "generated-at": string;
  tournaments: PublicTournamentIndexEntry[];
}

export interface PublicMatchEntry {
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

export type StatisticsScopeType = "tournament" | "month" | "cumulative";
export type StatisticsCustomType = "blade-bit" | "blade-ratchet" | "blade-ratchet-bit";

export interface StatisticsTopNSettings {
  tournament: number;
  month: number;
  cumulative: number;
}

export interface StatisticsMetricEntry {
  key: string;
  name: string;
  "adoption-count": number;
  "adoption-denominator": number;
  "adoption-rate": number;
  "overall-adoption-count"?: number;
  "overall-adoption-denominator"?: number;
  "overall-adoption-rate"?: number;
  wins: number;
  losses: number;
  "match-count": number;
  "win-rate": number | null;
  "usage-count"?: number;
  "usage-denominator"?: number;
  "usage-share"?: number;
  "usage-label"?: string;
}

export interface StatisticsPartSection {
  key: "lock-chip" | "blade" | "assist-blade" | "over-blade" | "ratchet" | "bit";
  label: string;
  "sort-order": number;
  "denominator-label": string;
  rows: StatisticsMetricEntry[];
  "sub-rows"?: StatisticsMetricEntry[];
}

export interface StatisticsCustomEntry extends StatisticsMetricEntry {
  parts: string[];
  "adoption-delta": number;
  "win-rate-delta": number | null;
}

export interface StatisticsCustomGroup {
  type: StatisticsCustomType;
  label: string;
  "top-limit": number;
  "average-adoption-rate": number;
  "overall-win-rate": number | null;
  ranking: StatisticsCustomEntry[];
  scatter: StatisticsCustomEntry[];
}

export interface PublicStatisticsPeriod {
  "scope-type": StatisticsScopeType;
  "scope-key": string;
  label: string;
  "participant-entry-count": number;
  "registered-entry-count": number;
  "registered-bey-count": number;
  "coverage-rate": number;
  "match-count": number;
  parts: StatisticsPartSection[];
  customs: StatisticsCustomGroup[];
}

export interface PublicStatisticsData {
  version: number;
  "generated-at": string;
  settings: StatisticsTopNSettings;
  tournaments: PublicStatisticsPeriod[];
  months: PublicStatisticsPeriod[];
  cumulative: PublicStatisticsPeriod | null;
}

export interface StaticDataFiles {
  [path: string]: string;
}

/** 大会参加者ごとの試合別レート変動復元用データです。 */
export interface MatchRatingBasis {
  "rating-before": number;
  "deviation-before": number;
  "rating-after": number;
  "contribution-deviation": number;
}


/** 非公開の大会別統計入力。公開統計には参加者キーや登録ベイを含めません。 */
export interface StatisticsRegisteredEntry {
  key: string;
  beys: BeyDefinition[];
  result: { wins: number; losses: number };
}

export interface TournamentStatisticsInput {
  version: 1;
  "tournament-id": string;
  "tournament-name": string;
  "held-on": string;
  "created-at": string;
  "finalized-at": string;
  revision: number;
  "participant-entry-count": number;
  "match-count": number;
  entries: StatisticsRegisteredEntry[];
}

/** 変更大会と影響する月だけを再集計します。累計は常に生成します。 */
export interface StatisticsDeltaPlan {
  "tournament-ids": string[];
  months: string[];
}

export interface BuildStatisticsFromInputsRequest {
  inputs: TournamentStatisticsInput[];
  parts: PartsData;
  settings?: Partial<StatisticsTopNSettings>;
  generatedAt?: string;
  selection?: StatisticsDeltaPlan;
}


/** 公開計算用。新規に必要な原本だけを渡して、確定済み統計入力と結合します。 */
export interface BuildBrowserStatisticsRequest extends Omit<BuildStatisticsFromInputsRequest, "inputs"> {
  cached: TournamentStatisticsInput[];
  bundles: { tournament: TournamentRecord; matches: MatchRecord[] }[];
}

export interface BrowserStatisticsResult {
  statistics: PublicStatisticsData;
  "statistics-input-updates": TournamentStatisticsInput[];
}

/** 確定済みレート履歴の照合にだけ使用する大会要約。試合計算には使用しません。 */
export type RatingReplayPrefixTournament = Pick<TournamentRecord,
  "tournament-id" | "held-on" | "created-at" | "finalized-at" | "participant-ids" | "revision">;
