import type { WorkspacePageKey } from "@workspace/features/workspace-navigation/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import { canEditPlayer, canEditTournament, canManageGlobalData } from "@shared/access";
import type {
  PartsData,
  PendingLoginCredential,
  PlayerRecord,
  RatingStateDocument,
  TournamentRecord,
  WorkspaceAccess,
} from "@shared/types";
import { buildPublicRatingStateData } from "@core/static-data";
import { saveWorkspacePartsDraft } from "@workspace/features/parts/saveWorkspacePartsDraft";
import { createWorkspaceNoticeActions } from "@workspace/features/notices/createWorkspaceNoticeActions";
import {
  applyPlayersToFirebase,
  ensurePrivateDataKeyDocument,
} from "@workspace/lib/firebase";
import { prepareWorkspaceRefresh } from "./prepareWorkspaceRefresh";
import { useWorkspaceRefreshLifecycle } from "./useWorkspaceRefreshLifecycle";
import { loadTerminalRestoreSnapshot } from "./loadTerminalRestoreSnapshot";
import { restoreTerminalWorkspace } from "./restoreTerminalWorkspace";
import { createWorkspacePublicationReads } from "./workspacePublicationReads";
import { collectWorkspaceUsage } from "./workspaceUsage";
import { useWorkspaceDraftAutosave } from "@workspace/features/workspace-drafts/useWorkspaceDraftAutosave";
import { createWorkspaceMasterDraftStorage } from "@workspace/features/workspace-drafts/createWorkspaceMasterDraftStorage";
import { applySelectedMasterDraftRestore } from "@workspace/features/workspace-drafts/applySelectedMasterDraftRestore";
import { restoreSelectedMasterDraft } from "@workspace/features/workspace-drafts/restoreSelectedMasterDraft";
import { createWorkspaceTournamentActions } from "@workspace/features/tournaments/createWorkspaceTournamentActions";
import { createWorkspaceMatchActions } from "@workspace/features/matches/createWorkspaceMatchActions";
import { useWorkspaceRatingFallback } from "@workspace/features/rating/useWorkspaceRatingFallback";
import { loadStaticPublicationStatus } from "@workspace/features/publish/staticPublicationClient";
import { readWorkspacePublicationSession } from "@workspace/features/publish/workspacePublicationSession";
import { publishWorkspaceTournament } from "@workspace/features/publish/publishWorkspaceTournament";
import { recoverTournamentPublication } from "@workspace/features/publish/recoverTournamentPublication";

import { listAdminUsers } from "@workspace/lib/firebase/adminUsers";

import {
  isPartsDraftDirty,
  loadPublishedPartsData,
  markPartsDraftPublished,
  replacePartsDraftFromPublished,
  savePartsDraft,
} from "@workspace/features/parts/partsStore";
import {
  loadPublishedWorkspaceData,
} from "@workspace/lib/publishedWorkspace";
import {
  recalculateWorkspaceInWorker,
} from "@workspace/lib/workspaceWorkerClient";
import { createLegacyHostingActions } from "@workspace/features/legacy-hosting/createLegacyHostingActions";
import { useWorkspaceStatisticsDraft } from "@workspace/features/statistics/useWorkspaceStatisticsDraft";
import { loadTournamentDrafts, saveTournamentDraft } from "@workspace/features/tournament-drafts/firestoreDrafts";
import { createWorkspaceTournamentDraftStorage } from "@workspace/features/tournament-drafts/createWorkspaceTournamentDraftStorage";
import { restoreSelectedTournamentDraft } from "@workspace/features/tournament-drafts/restoreSelectedTournamentDraft";
import { createWorkspacePublicationActions } from "@workspace/features/publish/createWorkspacePublicationActions";
import { publishWorkspaceMaster } from "@workspace/features/publish/publishWorkspaceMaster";
import type { TournamentDraftSummary } from "@workspace/features/tournament-drafts/types";
import { deleteMatchingWorkspaceDraft, loadMasterDrafts, saveMasterDraft } from "@workspace/features/workspace-drafts/firestoreDrafts";
import { draftTargetKey } from "@workspace/features/workspace-drafts/draftModel";
import type { ActiveWorkspaceDraft, MasterDraftCollection, PublishedDraftBase, DraftCollection } from "@workspace/features/workspace-drafts/types";
import type {
  WorkspaceData,
} from "@workspace/types/workspaceType";
import type { WorkspaceEditingConnection } from "@workspace/lib/workspaceConnection";

import {
  EMPTY_DATA,
  replaceTournamentBundle,
} from "./workspaceModel";
import { createWorkspacePlayerActions } from "@workspace/features/players/createWorkspacePlayerActions";
import { dirtyPlayerIds } from "@workspace/features/players/playerWorkspaceSync";

/** 管理画面の編集・一時保存・公開を接続モードに応じて制御します。 */
export function useWorkspaceController(access: WorkspaceAccess, { mode, apiBaseUrl }: WorkspaceEditingConnection) {
  const isStaticWorkspace = mode !== "legacy-hosting";
  const [data, setData] = useState<WorkspaceData>(EMPTY_DATA);
  const [committedPlayers, setCommittedPlayers] = useState<PlayerRecord[]>([]);
  const [publishedRatingState, setPublishedRatingState] = useState<RatingStateDocument | null>(null);
  const [pendingCredentials, setPendingCredentials] = useState<PendingLoginCredential[]>([]);
  const [partsData, setPartsData] = useState<PartsData | null>(null);
  const [partsDirty, setPartsDirty] = useState(false);
  const [currentPage, setCurrentPage] = useState<WorkspacePageKey>(
    isStaticWorkspace ? "export" : "players",
  );
  const [selectedTournamentId, setSelectedTournamentId] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  // 下書きの取得時に確認したトークンだけを使い、別端末の更新を保護します。
  const [draftTokens, setDraftTokens] = useState<Record<string, string>>({});
  const [masterDraftTokens, setMasterDraftTokens] = useState<Record<string, string>>({});
  const [activeDraft, setActiveDraft] = useState<ActiveWorkspaceDraft | undefined>();
  const publishedDraftBase = useRef<PublishedDraftBase | undefined>(undefined);
  // 権限チェック関数は安定した参照にして、大会フォームの再初期化を防ぎます。
  const canEditTournamentForAccess = useCallback(
    (tournament: TournamentRecord) => canEditTournament(access, tournament)
      && (!isStaticWorkspace || !activeDraft || (activeDraft["draft-kind"] === "tournament-drafts" && activeDraft["target-id"] === tournament["tournament-id"])),
    [access.uid, access.role, isStaticWorkspace, activeDraft],
  );

  const publicationReads = createWorkspacePublicationReads({
    access, apiBaseUrl, isStaticWorkspace, loadPublicationStatus: () => handleLoadCloudflarePreviewStatus(),
  });
  const { restorePreviewRatingHistory, loadConfirmedWorkspace, loadConfirmedPlayers, assertConfirmedRevision } = publicationReads;

  /** 編集したデータでなく、読み込んだ公開済み原本から比較値を取得します。 */
  async function currentDraftTargetKey(kind: DraftCollection, id: string, revision: number): Promise<string | undefined> {
    if (kind === "player-drafts") return undefined;
    const base = publishedDraftBase.current;
    if (!base || base.revision !== revision) throw new Error("一時保存の基準を読み直してください。");
    return draftTargetKey({ kind, id, base });
  }

  const { refreshData, refreshGate, isLoading, loadState } = useWorkspaceRefreshLifecycle<
    NonNullable<Awaited<ReturnType<typeof prepareWorkspaceRefresh>>>
  >({
    setError,
    setStatus,
    prepare: isCurrentRefresh => prepareWorkspaceRefresh({
      access, isStaticWorkspace, isCurrent: isCurrentRefresh, reads: publicationReads,
      loadPublicationStatus: handleLoadCloudflarePreviewStatus, assertCanManageGlobal,
      onRecoveredDraft: setActiveDraft,
      onDraftSelected: draft => {
        setActiveDraft(draft);
        setDraftTokens({});
        setMasterDraftTokens({});
      },
    }),
    applyPrepared: (prepared) => {
      const {
        serverDraft, nextBase, didRebase, committed, currentPublishedRatingState, resolvedLoadState, loadedData, loadedParts, navigation,
      } = prepared;
      if (navigation) {
        if (navigation.page === "matches") {
          setDraftTokens({ [navigation.id]: navigation.token });
          setSelectedTournamentId(navigation.id);
        } else {
          setMasterDraftTokens({ [navigation.key]: navigation.token });
        }
        setCurrentPage(navigation.page);
      }
      if (isStaticWorkspace) {
        if (serverDraft?.["draft-kind"] === "parts-drafts") savePartsDraft(loadedParts, loadedParts["updated-at"]);
        else replacePartsDraftFromPublished(loadedParts);
        setPendingCredentials([]);
      }
      setCommittedPlayers(committed);
      setPublishedRatingState(currentPublishedRatingState);
      setPartsData(loadedParts);
      setPartsDirty(isPartsDraftDirty());
      setData(loadedData);
      setSelectedTournamentId((current) => {
        const isCurrentPresent = loadedData.tournaments.some((bundle) => {
          return bundle.tournament["tournament-id"] === current;
        });
        return isCurrentPresent
          ? current
          : loadedData.tournaments.at(0)?.tournament["tournament-id"] ?? "";
      });
      if (isStaticWorkspace) publishedDraftBase.current = nextBase;
      if (didRebase) setStatus("編集対象が変更されていないため、一時保存を最新の公開基準へ更新しました。「公開情報を更新」から再実行できます。");
      return resolvedLoadState;
    },
  });

  useWorkspaceDraftAutosave({ accountUid: access.uid, data, isLoading, loadState, setError });

  const currentRatingStates = useWorkspaceRatingFallback(data, loadState, setError);

  const { usedPartIds, protectedPlayerIds } = useMemo(
    () => collectWorkspaceUsage(data.tournaments),
    [data.tournaments],
  );

  const unsyncedPlayerIds = useMemo(() => {
    return dirtyPlayerIds(data.players, committedPlayers);
  }, [data.players, committedPlayers]);

  const { statisticsDraft, currentStatisticsSourceKey, handleGenerateStatistics } = useWorkspaceStatisticsDraft({
    tournaments: data.tournaments,
    partsData,
    captureCurrentCalculation: refreshGate.capture,
    assertCanManageGlobal,
    setIsBusy,
    setError,
    setStatus,
  });

  async function runBusy(action: () => Promise<void>, successMessage: string, isCurrent?: () => boolean) {
    setError("");
    setStatus("");
    setIsBusy(true);
    try {
      await action();
      if (isCurrent?.() !== false) setStatus(successMessage);
    } catch (caughtError) {
      if (isCurrent?.() === false) return;
      setError(caughtError instanceof Error ? caughtError.message : "処理を完了できませんでした。");
      throw caughtError;
    } finally {
      setIsBusy(false);
    }
  }

  const { persistMasterDraft, handleLoadMasterDrafts } = createWorkspaceMasterDraftStorage({
    uid: access.uid, isStaticWorkspace, activeDraft, baseRevision: data["cloudflare-preview-revision"] ?? 0,
    masterDraftTokens, assertCanManageGlobal, currentDraftTargetKey,
    saveMasterDraft: (...args) => saveMasterDraft(...args),
    loadMasterDrafts: (...args) => loadMasterDrafts(...args),
    setMasterDraftTokens, setActiveDraft,
  });

  function handleRestoreMasterDraft(kind: MasterDraftCollection, summary: TournamentDraftSummary) {
    return applySelectedMasterDraftRestore({
      access, kind, summary, data, committedPlayers, protectedPlayerIds, usedPartIds,
      loadConfirmedPlayers, assertConfirmedRevision, isStaticWorkspace, assertCanManageGlobal,
      captureCurrent: refreshGate.capture, runBusy, restoreSelectedMasterDraft: (...args) => restoreSelectedMasterDraft(...args),
      savePartsDraft: (...args) => savePartsDraft(...args),
      setData, setPendingCredentials, setPartsData, setPartsDirty, setMasterDraftTokens,
    });
  }

  /** 画面の非表示に依存せず、全更新経路で権限を強制します。 */
  function assertCanEditTournament(tournament: TournamentRecord): void {
    if (isStaticWorkspace && activeDraft && (activeDraft["draft-kind"] !== "tournament-drafts" || activeDraft["target-id"] !== tournament["tournament-id"])) {
      throw new Error("別の一時保存を確定または破棄してください。");
    }
    if (!canEditTournament(access, tournament)) {
      throw new Error("この大会の編集権限がありません。");
    }
  }

  function assertCanManageGlobal(): void {
    if (!canManageGlobalData(access)) {
      throw new Error("この操作はスーパー管理者専用です。");
    }
  }

  const { handleSaveTournamentDraft, handleLoadTournamentDrafts, handleRestoreTournamentDraft } =
    createWorkspaceTournamentDraftStorage({
      uid: access.uid, data, selectedTournamentId, draftTokens, assertCanEditTournament,
      currentDraftTargetKey: (id, revision) => currentDraftTargetKey("tournament-drafts", id, revision),
      captureCurrent: refreshGate.capture, runBusy, loadTournamentDrafts: (...args) => loadTournamentDrafts(...args),
      saveTournamentDraft: (...args) => saveTournamentDraft(...args),
      restoreSelectedTournamentDraft: (...args) => restoreSelectedTournamentDraft(...args),
      replaceTournamentBundle, setData, setDraftTokens, setActiveDraft, setSelectedTournamentId, setError,
    });

  const { handlePublishMasterDraft, handleSaveCloudflarePreview, handleRecoverTournamentPublication } =
    createWorkspacePublicationActions({
      uid: access.uid, apiBaseUrl, data, activeDraft, selectedTournamentId, draftTokens,
      currentDraftTargetKey: (id, revision) => currentDraftTargetKey("tournament-drafts", id, revision),
      assertCanManageGlobal, assertCanEditTournament, loadConfirmedWorkspace, refreshData, handleSaveTournamentDraft,
      publishWorkspaceMaster: (...args) => publishWorkspaceMaster(...args),
      publishWorkspaceTournament: (...args) => publishWorkspaceTournament(...args),
      recoverTournamentPublication: (...args) => recoverTournamentPublication(...args),
      readWorkspacePublicationSession: (...args) => readWorkspacePublicationSession(...args),
      setIsBusy, setError, setStatus, setActiveDraft, setDraftTokens, setMasterDraftTokens,
    });

  const { handleSavePlayerDraft, handleDeletePlayerDraft, handleApplyPlayers } = createWorkspacePlayerActions({
    access, data, committedPlayers, protectedPlayerIds, unsyncedPlayerIds, pendingCredentials, isStaticWorkspace,
    captureCurrent: refreshGate.capture, recalculateWorkspaceInWorker, runBusy, persistMasterDraft,
    applyPlayersToFirebase: (...args) => applyPlayersToFirebase(...args),
    handlePublishMasterDraft, setData, setPendingCredentials, setCommittedPlayers, setError, setStatus,
  });

  const { handleCreateTournament, handleUpdateTournamentManagers, handleUpdateTournament, handleSaveBeyTournament, handleDeleteTournament } =
    createWorkspaceTournamentActions({
      access, isStaticWorkspace, hasActiveDraft: !!activeDraft, data, selectedTournamentId, setData,
      setSelectedTournamentId, setCurrentPage, assertCanManageGlobal, assertCanEditTournament, runBusy, replaceTournamentBundle,
      recalculateWorkspaceInWorker, listAdminUsers, captureCurrent: refreshGate.capture,
    });

  const { handleSaveMatch, handleFinalizePreliminary, handleFinalizeTournament } = createWorkspaceMatchActions({
    data, setData, assertCanEditTournament, replaceTournamentBundle, recalculateWorkspaceInWorker, runBusy, captureCurrent: refreshGate.capture,
  });

  function handleSavePartsDraft(nextPartsData: PartsData, shouldPublish = false) {
    return saveWorkspacePartsDraft({
      nextPartsData, shouldPublish, isStaticWorkspace, assertCanManageGlobal,
      captureCurrent: refreshGate.capture, runBusy, persistMasterDraft,
      publishMasterDraft: handlePublishMasterDraft, setPartsData, setPartsDirty, setStatus,
    });
  }

  const { handleSaveNotice, handleDeleteNotice } = createWorkspaceNoticeActions({
    isStaticWorkspace,
    notices: data.notices,
    editNotices: update => setData(current => ({ ...current, notices: update(current.notices) })),
    assertCanManageGlobal,
    captureCurrent: refreshGate.capture,
    runBusy,
    persistMasterDraft,
    publishMasterDraft: handlePublishMasterDraft,
    setStatus,
  });

  function handleRestoreTerminalDataFromCloud() {
    return restoreTerminalWorkspace({
      isStaticWorkspace,
      hasActiveDraft: !!activeDraft,
      assertCanManageGlobal,
      confirmRestore: message => window.confirm(message),
      beginRestore: refreshGate.begin,
      loadSnapshot: () => loadTerminalRestoreSnapshot(isStaticWorkspace, {
        ensurePrivateDataKeyDocument, loadConfirmedWorkspace, loadPublishedWorkspaceData, restorePreviewRatingHistory,
        loadConfirmedPlayers, loadPublishedPartsData, assertConfirmedRevision,
      }),
      applySnapshot: ({ restoredData, publishedParts }) => {
        replacePartsDraftFromPublished(publishedParts);
        // 照合済みの復元結果を、画面と次の一時保存の両方で同じ公開基準として使います。
        if (isStaticWorkspace) {
          publishedDraftBase.current = {
            revision: restoredData["cloudflare-preview-revision"] ?? 0,
            data: restoredData,
            parts: publishedParts,
          };
        }
        setCommittedPlayers(restoredData.players);
        setPublishedRatingState(restoredData["rating-state"]);
        setPartsData(publishedParts);
        setPartsDirty(false);
        setPendingCredentials([]);
        setData(restoredData);
        setSelectedTournamentId(restoredData.tournaments.at(0)?.tournament["tournament-id"] ?? "");
      },
      runBusy,
    });
  }

  const { handleRepublishTournamentStaticData, handlePublishStaticData } = createLegacyHostingActions({
    data,
    partsData,
    unsyncedPlayerIds,
    statisticsDraft,
    currentStatisticsSourceKey,
    assertCanManageGlobal,
    setIsBusy,
    setError,
    onPublished: ({ publishData, ratingState }) => {
      markPartsDraftPublished();
      setPartsDirty(false);
      setPublishedRatingState(buildPublicRatingStateData(publishData.players, ratingState));
      setData(publishData);
    },
  });

  /** 公開状態の読込だけでは端末下書きの基準番号を変更しません。 */
  const handleLoadCloudflarePreviewStatus = useCallback(async () => {
    const session = readWorkspacePublicationSession(apiBaseUrl, access.uid);
    if (!session) {
      throw new Error("検証用APIの設定または管理者権限を確認してください。");
    }
    return loadStaticPublicationStatus(session.apiBaseUrl, await session.getIdToken());
  }, [access.uid, access.role, apiBaseUrl]);

  /** 破棄は取得時の内容に限定し、別端末の変更を消さないようにします。 */
  async function handleDiscardActiveDraft() {
    if (!isStaticWorkspace || !activeDraft) return;
    if (activeDraft["is-publishing"]) { setError("公開処理中の一時保存は破棄できません。"); return; }
    if (!window.confirm("一時保存を破棄し、公開済みデータに戻しますか？")) return;
    setIsBusy(true);
    setError("");
    try {
      const result = await deleteMatchingWorkspaceDraft({
        uid: access.uid, collection: activeDraft["draft-kind"], id: activeDraft["target-id"], expected: activeDraft.document,
      });
      if (result === "changed") throw new Error("別端末で更新されています。再読み込みしてください。");
      await refreshData();
    } catch (error) {
      setError(error instanceof Error ? error.message : "一時保存を破棄できませんでした。");
    } finally {
      setIsBusy(false);
    }
  }

  function openTournament(tournamentId: string) {
    setSelectedTournamentId(tournamentId);
    setCurrentPage("matches");
  }

  function openResults(tournamentId: string) {
    setSelectedTournamentId(tournamentId);
    setCurrentPage("matches");
  }

  return {
    data,
    access,
    canEditTournament: canEditTournamentForAccess,
    canEditPlayer: (player: PlayerRecord) => canEditPlayer(access, player)
      && (!isStaticWorkspace || !activeDraft || (activeDraft["draft-kind"] === "player-drafts" && activeDraft["target-id"] === player["management-id"])),
    activeDraft,
    handleDiscardActiveDraft,
    committedPlayers,
    publishedRatingState,
    pendingCredentials,
    partsData,
    partsDirty,
    statisticsDraft,
    currentPage,
    setCurrentPage,
    selectedTournamentId,
    setSelectedTournamentId,
    isLoading,
    loadState,
    isBusy,
    error,
    status,
    currentRatingStates,
    usedPartIds,
    unsyncedPlayerIds,
    protectedPlayerIds,
    currentStatisticsSourceKey,
    refreshData,
    handleSavePlayerDraft,
    handleDeletePlayerDraft,
    handleApplyPlayers,
    handleCreateTournament,
    handleSaveTournamentDraft,
    handleLoadTournamentDrafts,
    handleLoadMasterDrafts,
    handleRestoreMasterDraft,
    handleRestoreTournamentDraft,
    handleUpdateTournament,
    handleUpdateTournamentManagers,
    handleSaveBeyTournament,
    handleDeleteTournament,
    handleSaveMatch,
    handleFinalizePreliminary,
    handleFinalizeTournament,
    handleSavePartsDraft,
    handleSaveNotice,
    handleDeleteNotice,
    handleRestoreTerminalDataFromCloud,
    handleGenerateStatistics,
    handleRepublishTournamentStaticData,
    handlePublishStaticData,
    handleSaveCloudflarePreview,
    handlePublishMasterDraft,
    handleRecoverTournamentPublication,
    openTournament,
    openResults,
  };
}
