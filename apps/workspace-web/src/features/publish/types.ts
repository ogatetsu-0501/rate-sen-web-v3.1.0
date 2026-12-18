import type { MatchRatingBasis, MatchRecord, NoticesData, PartsData, PublicPlayersData, PublicStatisticsData, RatingStateDocument, RatingReplayHistory, TournamentRecord, RatingReplayPrefixTournament, TournamentStatisticsInput, StatisticsDeltaPlan } from "@shared/types";
import type { ActiveWorkspaceDraft, DraftCleanupInput } from "@workspace/features/workspace-drafts/types";
import type { InitialPublishedWorkspaceResult } from "@workspace/lib/publishedWorkspace";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import type { publishWorkspaceMaster } from "./publishWorkspaceMaster";
import type { publishWorkspaceTournament } from "./publishWorkspaceTournament";
import type { recoverTournamentPublication } from "./recoverTournamentPublication";
import type { readWorkspacePublicationSession } from "./workspacePublicationSession";

/** 管理者端末で計算済みの大会を、検証用Workerへ渡す単位です。 */
export interface CloudflarePreviewSnapshot {
  version: 1;
  tournament: TournamentRecord;
  matches: MatchRecord[];
  "match-rating-basis"?: Record<string, MatchRatingBasis>;
  "rating-changes-by-match"?: Record<string, Record<string, number>>;
  "rating-state": RatingStateDocument;
  statistics: PublicStatisticsData;
}

/** 検証用R2に保存された不変オブジェクトの識別情報です。 */
export interface CloudflarePreviewSaveResult {
  id: string;
  "object-key": string;
  "tournament-id": string;
  "tournament-revision": number;
}

/** 公開マスターと、端末下書きが基準にした全体公開リビジョンです。 */
export interface CloudflarePreviewPublicationInput {
  "expected-revision": number;
  "rating-replay-history"?: RatingReplayHistory;
  masters: {
    players: PublicPlayersData;
    parts: PartsData;
    notices: NoticesData;
    "rating-participant-ids": string[];
    /** 公開候補にだけ保存する、再計算に必要な最小限の選手属性です。 */
    "calculation-players"?: { "management-id": string; "created-at": string }[];
  };
  snapshots: CloudflarePreviewSnapshot[];
}

/** 配信前の公開候補がR2へ確定した結果です。 */
export interface CloudflarePreviewPublicationResult {
  revision: number;
  "candidate-key": string;
  status: "staged";
}

/** R2で管理する公開処理の状態。配信済み番号は候補番号とは独立します。 */
export interface CloudflarePreviewDeploymentStatus {
  revision: number;
  status: "empty" | "staged" | "publishing" | "published" | "failed" | "activation-uncertain";
  "published-revision": number;
  "publication-reserved"?: boolean;
  "updated-at": string;
  "error-code": string;
  "draft-token"?: string;
  "draft-target-id"?: string;
  "published-draft-receipt"?: { revision: number; "draft-token": string; "draft-target-id": string };
}

/** 公開対象大会だけを送信し、他の下書きを混ぜないための入力です。 */
export interface ScopedTournamentRequest {
  "reservation-token"?: string;
  "expected-revision": number;
  "expected-tournament-revision": number;
  "draft-token"?: string;
  tournament: TournamentRecord;
  matches: MatchRecord[];
}

export interface ScopedTournamentCalculationInput {
  revision: number;
  proposalId: string;
  tournamentId: string;
  bundles: import("@workspace/types/workspaceType").TournamentBundle[];
  /** 新APIは更新対象外の原本を返さず、確定済み履歴の照合用要約を返します。 */
  "rating-prefix": RatingReplayPrefixTournament[];
  "statistics-inputs": TournamentStatisticsInput[];
  "statistics-input-mode": "browser-v1";
  "asset-format"?: "static-v1";
  "statistics-delta-plan"?: StatisticsDeltaPlan;
  masters: { players: PublicPlayersData; parts: PartsData; notices: NoticesData };
  settings: import("@shared/types").StatisticsTopNSettings;
  "calculation-players": Pick<import("@shared/types").PlayerRecord, "management-id" | "created-at" | "is-rating-participant">[];
  "rating-replay-history": RatingReplayHistory;
  "recalculation-start-index": number;
  "recalculated-tournament-ids": string[];
  "checkpoint-event-keys": string[];
}

export interface ScopedTournamentCommitInput {
  "reservation-token"?: string;
  "recalculate-from-latest"?: boolean;
  "expected-revision": number;
  "rating-updates": {
    "tournament-id": string;
    "public-ratings": NonNullable<TournamentRecord["public-ratings"]>;
    "match-rating-basis": Record<string, MatchRatingBasis>;
    /** 管理者ブラウザが暗号化・生成した大会JSONです。 */
    "prepared-asset": string;
  }[];
  checkpoints: RatingReplayHistory["checkpoints"];
  "rating-state": RatingStateDocument;
  statistics: PublicStatisticsData;
  "statistics-mode": "full-v1" | "delta-v1";
  "statistics-input-updates": TournamentStatisticsInput[];
}

/** 確定操作の正常な返り値に、状態照会用の「要照合」や公開途中は含めません。 */
export type ScopedTournamentCommitResult = Pick<CloudflarePreviewDeploymentStatus, "revision" | "published-revision"> & {
  status: "published";
};

/** マスター公開は保存済み下書きのトークンを使い、再送でも同じ候補を参照します。 */
export type ScopedMasterPublicationRequest = {
  "reservation-token"?: string;
  "expected-revision": number;
  "draft-token": string;
} & (
  | { kind: "player-add" | "player-display-update"; "player-id": string }
  | { kind: "part-add"; additions: Pick<import("@shared/types").PartEntry, "type-id" | "name">[] }
  | { kind: "notice-update"; "notice-id": string; notice: Pick<import("@shared/types").NoticeEntry, "published-on" | "title" | "url"> | null }
);

export interface ValidatePlayerMasterInput {
  access: import("@shared/types").WorkspaceAccess;
  value: Extract<import("@workspace/features/workspace-drafts/types").MasterDraftValue, { kind: "player" }>;
  current?: import("@shared/types").PlayerRecord;
}


/** 新Static Assets経路では、下書きトークンと確定大会revisionを必須にする。 */
export type StaticTournamentRequest = Omit<ScopedTournamentRequest, "reservation-token" | "draft-token"> & { "draft-token": string };
export interface StaticTournamentCommitRequest {
  proposal: StaticTournamentRequest;
  commit: ScopedTournamentCommitInput;
}

export interface ResolvedMasterPublicationRevision {
  revision: number;
  isPublished: boolean;
}

export interface PublishWorkspaceMasterOptions {
  apiBaseUrl: string;
  uid: string;
  expectedDraftToken?: string;
  getIdToken: () => Promise<string>;
  assertCanManageGlobal: () => void;
  loadConfirmedWorkspace: () => Promise<InitialPublishedWorkspaceResult>;
  refreshData: () => Promise<void>;
  onActiveDraft: (draft: ActiveWorkspaceDraft | undefined) => void;
  onDraftToken: (key: string, token: string) => void;
  onStatus: (message: string) => void;
  onError: (message: string) => void;
}

export interface PublishWorkspaceTournamentOptions {
  apiBaseUrl: string;
  uid: string;
  bundle: TournamentBundle;
  revision: number;
  draftToken?: string;
  getIdToken: () => Promise<string>;
  assertCanEditTournament: (tournament: TournamentBundle["tournament"]) => void;
  currentDraftTargetKey: () => Promise<string | undefined>;
  loadConfirmedWorkspace: () => Promise<InitialPublishedWorkspaceResult>;
  refreshData: () => Promise<void>;
  recover: (onProgress: (message: string) => void) => Promise<void>;
  onActiveDraft: (draft: ActiveWorkspaceDraft | undefined) => void;
  onDraftToken: (token: string) => void;
  onError: (message: string) => void;
  onStatus: (message: string) => void;
  onProgress: (message: string) => void;
}

export interface WorkspacePublicationActionsOptions {
  uid: string;
  apiBaseUrl: string;
  data: WorkspaceData;
  activeDraft?: ActiveWorkspaceDraft;
  selectedTournamentId: string;
  draftTokens: Record<string, string>;
  currentDraftTargetKey: (id: string, revision: number) => Promise<string | undefined>;
  assertCanManageGlobal: PublishWorkspaceMasterOptions["assertCanManageGlobal"];
  assertCanEditTournament: PublishWorkspaceTournamentOptions["assertCanEditTournament"];
  loadConfirmedWorkspace: PublishWorkspaceMasterOptions["loadConfirmedWorkspace"];
  refreshData: PublishWorkspaceMasterOptions["refreshData"];
  handleSaveTournamentDraft: () => Promise<void>;
  publishWorkspaceMaster: typeof publishWorkspaceMaster;
  publishWorkspaceTournament: typeof publishWorkspaceTournament;
  recoverTournamentPublication: typeof recoverTournamentPublication;
  readWorkspacePublicationSession: typeof readWorkspacePublicationSession;
  setIsBusy: (value: boolean) => void;
  setError: (value: string) => void;
  setStatus: (value: string) => void;
  setActiveDraft: PublishWorkspaceMasterOptions["onActiveDraft"];
  setDraftTokens: (value: Record<string, string>) => void;
  setMasterDraftTokens: (value: Record<string, string>) => void;
}

export interface ReleaseUncommittedPublicationDraftOptions {
  lock: DraftCleanupInput | undefined;
  hasCommitStarted: boolean;
  onActiveDraft: (draft: ActiveWorkspaceDraft | undefined) => void;
  onStatus: (status: string) => void;
}

export interface RecoverTournamentPublicationOptions {
  apiBaseUrl: string;
  uid: string;
  getIdToken: () => Promise<string>;
  loadConfirmedWorkspace: () => Promise<InitialPublishedWorkspaceResult>;
  refreshData: () => Promise<void>;
  onProgress: (message: string) => void;
}
