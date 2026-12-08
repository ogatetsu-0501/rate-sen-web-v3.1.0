// 共通型の公開入口。既存の @shared/types を維持し、定義は用途別に管理します。
export type {
  WorkspaceRole,
  WorkspaceAccess,
  ControlUserRecord,
  PlayerRecord,
  AccountRecord,
  PrivateDataKeyDocument,
  PendingLoginCredential,
} from "./types/identity";

export type {
  BeyDefinition,
  PartCategory,
  PartEntry,
  PartsData,
  NoticeEntry,
  NoticesData,
} from "./types/masters";

export type {
  PreliminaryGroupName,
  PreliminaryLeagueCount,
  FinalsAdvanceMode,
  TournamentFormat,
  PreliminaryMatchCountsByLeagueSize,
  FinalsAdvanceCounts,
  FinalRoundName,
  RoundName,
  TournamentBeyEntries,
  PublicTournamentRating,
  TournamentRecord,
  MatchRecord,
  ScheduledMatch,
  RatingReplayPrefixTournament,
} from "./types/tournament";

export type {
  RatingState,
  PlayerTournamentRating,
  TournamentRatingResult,
  RatingReplayCheckpoint,
  RatingResetEvent,
  RatingReplayHistory,
  RatingReplayResult,
  RatingCalculation,
  RatingStateDocument,
  MatchRatingBasis,
} from "./types/rating";

export type {
  EncryptedPayload,
  PublicPlayerEntry,
  PublicPlayersData,
  PublicTournamentIndexEntry,
  PublicTournamentIndexData,
  PublicMatchEntry,
  MonthlyTournamentEntry,
  PublicTournamentAssetV2,
  StaticPublicTournamentAssetV2,
  StaticPublicTournamentIndexEntry,
  MonthlyTournamentPrivateEntry,
  MonthlyTournamentPrivateData,
  MonthlyTournamentData,
  StaticDataFiles,
} from "./types/public-data";

export type {
  StatisticsScopeType,
  StatisticsCustomType,
  StatisticsTopNSettings,
  StatisticsMetricEntry,
  StatisticsPartSection,
  StatisticsCustomEntry,
  StatisticsCustomGroup,
  PublicStatisticsPeriod,
  PublicStatisticsData,
  StatisticsRegisteredEntry,
  TournamentStatisticsInput,
  StatisticsDeltaPlan,
  BuildStatisticsFromInputsRequest,
  BuildBrowserStatisticsRequest,
  BrowserStatisticsResult,
} from "./types/statistics";
