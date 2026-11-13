import type {
  NoticeEntry,
  PartsData,
  PlayerRecord,
  PrivateDataKeyDocument,
  RatingStateDocument,
  StaticDataFiles,
  StatisticsTopNSettings,
} from "@shared/types";
import type { TournamentWithMatches } from "../rating";

/**
 * Firestoreが保持する大会ごとの管理用記録。
 * savedは最新の編集中内容、publishedは最後に公開を承認した確定内容です。
 * 保存だけ実行してもpublishedは変更しません。
 */
export interface ManagedTournamentPublication {
  "tournament-id": string;
  "saved": TournamentWithMatches;
  "published": TournamentWithMatches | null;
  "saved-revision": number;
  "published-revision": number | null;
}

/** 全管理者の公開承認済み大会から最終データを生成するための入力です。 */
export interface FinalPublicationInput {
  records: ManagedTournamentPublication[];
  players: PlayerRecord[];
  parts: PartsData;
  keyDocument: PrivateDataKeyDocument;
  notices: NoticeEntry[];
  statisticsSettings?: Partial<StatisticsTopNSettings>;
  generatedAt: string;
}

/** Hostingへ原子的に切り替える最終JSON一式と、現在のレート状態です。 */
export interface FinalPublicationOutput {
  files: StaticDataFiles;
  "rating-state": RatingStateDocument;
  "published-tournament-ids": string[];
}

/** 公開状態の復旧前に確認する、外部APIに依存しない照合情報です。 */
export interface PublicationRecoveryCheck {
  requestedOperationId: string;
  lockedOperationId: string;
  recordedOperationId: string;
  operationStatus: string;
  expectedVersion: string;
  liveVersion: string;
  expectedRevision: number;
  savedRevision: number;
}

/** UIへ表示する復旧可能性の判定です。 */
export type PublicationRecoveryAssessment =
  | "ready"
  | "operation-mismatch"
  | "release-mismatch"
  | "revision-mismatch";
