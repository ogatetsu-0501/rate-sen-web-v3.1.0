import type { Dispatch, SetStateAction } from "react";
import type { AdminUserSummary } from "@workspace/features/admin-users/types";
import type { WorkspacePageKey } from "@workspace/features/workspace-navigation/navigation";
import type { listAdminUsers as loadAdminUsers } from "@workspace/lib/firebase/adminUsers";
import type { TournamentBundle, WorkspaceData } from "@workspace/types/workspaceType";
import type { preliminaryAssignmentRatingStates, preliminaryLeagueSizeKey } from "@core/league";
import type {
  FinalsAdvanceMode,
  FinalsAdvanceCounts,
  PreliminaryGroupName,
  PreliminaryLeagueCount,
  PreliminaryMatchCountsByLeagueSize,
  TournamentFormat,
  ScheduledMatch,
  RatingState,
  TournamentRecord,
  WorkspaceAccess,
} from "@shared/types";
import type { useTournamentEditDraft } from "./useTournamentEditDraft";

export interface TournamentUpdateInput {
  "tournament-id": string;
  "tournament-name": string;
  "held-on": string;
  "participant-ids": string[];
  "tournament-format": TournamentFormat;
  "tournament-seed-player-ids": string[];
  "tournament-seed-slots"?: Array<string | null>;
  "preliminary-league-count": PreliminaryLeagueCount;
  "preliminary-match-count": number;
  "preliminary-match-counts-by-league-size": PreliminaryMatchCountsByLeagueSize;
  "grants-next-placement-rating-protection": boolean;
  "preliminary-groups": Partial<Record<PreliminaryGroupName, string[]>>;
  "finals-advance-mode": FinalsAdvanceMode;
  "finals-advance-counts"?: FinalsAdvanceCounts;
  "finals-third-place-match": boolean;
  "collect-bey-data": boolean;
  "placement-player-ids": string[];
}

/** 大会の主担当と共同管理者を設定する入力です。作成者UIDは変更しません。 */
export interface TournamentManagersUpdateInput {
  "tournament-id": string;
  "owner-uid": string;
  "manager-uids": string[];
}

/** 統合タブでは新規と修正を切り替え、旧Firebase画面は両方を表示します。 */
export type TournamentEditorMode = "all" | "create" | "edit";

/** 印刷用空欄リーグ表のグループ・参加枠・対戦順です。 */
export interface BlankLeagueTemplate {
  groupName: PreliminaryGroupName;
  playerIds: string[];
  matches: ScheduledMatch[];
}

export interface TournamentPreliminaryControlsProps {
  leagueCount: PreliminaryLeagueCount;
  availableLeagueCounts: readonly PreliminaryLeagueCount[];
  leagueSizes: readonly number[];
  matchCountsByLeagueSize: PreliminaryMatchCountsByLeagueSize;
  matchCount: number;
  leagueCountDisabled?: boolean;
  onLeagueCountChange?: (count: PreliminaryLeagueCount) => void;
  onMatchCountChange?: (sizeKey: ReturnType<typeof preliminaryLeagueSizeKey>, count: number) => void;
}

export interface TournamentFinalsControlsProps {
  leagueCount: PreliminaryLeagueCount;
  finalsMode: FinalsAdvanceMode;
  finalsCounts: FinalsAdvanceCounts;
  leagueCapacities: readonly number[];
  defaultFinalsCounts: FinalsAdvanceCounts;
  isEditing?: boolean;
  onModeChange: (mode: FinalsAdvanceMode) => void;
  onAdvancingChange: (group: PreliminaryGroupName, count: number) => void;
}

export interface TournamentIdentityFieldsProps {
  name: string;
  heldOn: string;
  format: TournamentFormat;
  onNameChange: (value: string) => void;
  onHeldOnChange: (value: string) => void;
  onFormatChange: (value: TournamentFormat) => void;
}

export interface TournamentManagersPanelProps {
  createdByUid: string | undefined;
  adminUsers: AdminUserSummary[];
  adminUsersError: string;
  editOwnerUid: string;
  editManagerUids: string[];
  isBusy: boolean;
  onOwnerChange: (uid: string) => void;
  onManagerChange: (uid: string, checked: boolean) => void;
  onSave: () => Promise<void>;
}

export interface TournamentSelectionOption {
  id: string;
  label: string;
}

export interface GroupParticipantOption {
  id: string;
  name: string;
}

export interface TournamentCreationInput {
  name: string;
  heldOn: string;
  participantIds: string[];
  groupAssignments: TournamentRecord["preliminary-groups"];
  tournamentFormat: TournamentFormat;
  ratingPrioritySeeding?: boolean;
  leagueCount: PreliminaryLeagueCount;
  matchCount: number;
  matchCountsByLeagueSize: PreliminaryMatchCountsByLeagueSize;
  finalsMode: FinalsAdvanceMode;
  finalsCounts: FinalsAdvanceCounts;
  finalsThirdPlaceMatch: boolean;
  collectBeyData: boolean;
  grantsNextPlacementRatingProtection: boolean;
  ratingStates: Record<string, RatingState>;
  previousTournaments: TournamentRecord[];
  timestamp: string;
}

export interface TournamentUpdateDraft {
  currentTournament: TournamentRecord;
  editTournamentId: string;
  editName: string;
  editHeldOn: string;
  editParticipantIds: string[];
  editTournamentFormat: TournamentFormat;
  editTournamentSeedPlayerIds: string[];
  editRatingPrioritySeeding?: boolean;
  editLeagueCount: PreliminaryLeagueCount;
  editMatchCount: number;
  editMatchCountsByLeagueSize: PreliminaryMatchCountsByLeagueSize;
  editGroupAssignments: TournamentRecord["preliminary-groups"];
  editFinalsMode: FinalsAdvanceMode;
  editFinalsCounts: FinalsAdvanceCounts;
  editFinalsThirdPlaceMatch: boolean;
  editCollectBeyData: boolean;
  editGrantsNextPlacementRatingProtection: boolean;
  editPlacements: string[];
  ratingStates: Record<string, RatingState>;
  previousTournaments: TournamentRecord[];
}

export interface PreparedTournamentUpdate {
  nextTournament: TournamentRecord;
  nextFinalsMode: FinalsAdvanceMode;
  nextFinalsCounts: FinalsAdvanceCounts | undefined;
  nextTournamentSeedPlayerIds: string[];
}

export type TournamentUpdatePreparationResult = PreparedTournamentUpdate | { error: string };
export type TournamentUpdateSubmission = { structureChanged: boolean; update: TournamentUpdateInput };

type EditGroupState = Pick<ReturnType<typeof useTournamentEditDraft>,
  "editBundle" | "editTournamentId" | "editHeldOn" | "editLeagueCount" | "editTournamentFormat" |
  "editParticipantIds" | "editParticipantSelectionLimit" | "setEditLeagueCount" | "setEditMatchCount" |
  "setEditMatchCountsByLeagueSize" | "setEditFinalsMode" | "setEditFinalsCounts" |
  "setEditGroupAssignments" | "setEditTournamentFormat" | "setEditTournamentSeedPlayerIds" |
  "setEditParticipantIds">;

export interface TournamentEditGroupControlsInput {
  editState: EditGroupState;
  ratingStates: Record<string, RatingState>;
  tournaments: TournamentBundle[];
  setError: (message: string) => void;
}

export type GroupAssignments = Partial<Record<PreliminaryGroupName, string[]>>;
export interface DrawTournamentGroupsInput {
  ids: string[];
  ratingStates: Record<string, RatingState>;
  tournaments: TournamentBundle[];
  target: Parameters<typeof preliminaryAssignmentRatingStates>[3];
  seed: () => string;
  leagueCount: PreliminaryLeagueCount;
}

export interface TournamentLeagueDraft {
  matchCounts: PreliminaryMatchCountsByLeagueSize;
  matchCount: number;
  assignments: GroupAssignments;
}

export interface WorkspaceTournamentActionsOptions {
  access: WorkspaceAccess;
  isStaticWorkspace: boolean;
  hasActiveDraft: boolean;
  data: WorkspaceData;
  selectedTournamentId: string;
  setData: Dispatch<SetStateAction<WorkspaceData>>;
  setSelectedTournamentId: (id: string) => void;
  setCurrentPage: (page: WorkspacePageKey) => void;
  assertCanManageGlobal: () => void;
  assertCanEditTournament: (tournament: TournamentRecord) => void;
  captureCurrent: () => () => boolean;
  runBusy: (action: () => Promise<void>, message: string, isCurrent?: () => boolean) => Promise<void>;
  replaceTournamentBundle: (data: WorkspaceData, bundle: TournamentBundle) => WorkspaceData;
  recalculateWorkspaceInWorker: (data: WorkspaceData) => Promise<WorkspaceData>;
  listAdminUsers: typeof loadAdminUsers;
}

export interface BlankLeagueSheetsOptions {
  hasPreliminary: boolean;
  participantCount: number;
  hasValidMatchCounts: boolean;
  leagueCount: PreliminaryLeagueCount;
  matchCount: number;
  matchCountsByLeagueSize: PreliminaryMatchCountsByLeagueSize;
  finalsMode: FinalsAdvanceMode;
  setError: (message: string) => void;
}

export interface TournamentCreateDraftOptions {
  ratingStates: Record<string, RatingState>;
  tournaments: TournamentBundle[];
  setError: (message: string) => void;
}

export interface TournamentCreationOptions {
  ratingStates: Record<string, RatingState>;
  tournaments: TournamentBundle[];
  onCreate: (bundle: TournamentBundle) => Promise<void>;
  onCreated: (tournamentId: string) => void;
}

export interface TournamentEditDraftOptions {
  tournaments: TournamentBundle[];
  mode: TournamentEditorMode;
  selectedTournamentId: string | undefined;
  canEditTournament: ((tournament: TournamentRecord) => boolean) | undefined;
  onOpen: (tournamentId: string) => void;
  setError: (message: string) => void;
  resetManagers: (tournament: TournamentRecord) => void;
}

export interface TournamentEditSubmissionOptions {
  mode: TournamentEditorMode;
  controlledEditId: string | undefined;
  currentTournament: TournamentUpdateDraft["currentTournament"] | undefined;
  draft: Omit<TournamentUpdateDraft, "currentTournament" | "ratingStates" | "previousTournaments">;
  ratingStates: TournamentUpdateDraft["ratingStates"];
  tournaments: TournamentBundle[];
  onUpdate: (input: TournamentUpdateInput) => Promise<void>;
  setError: (message: string) => void;
}
