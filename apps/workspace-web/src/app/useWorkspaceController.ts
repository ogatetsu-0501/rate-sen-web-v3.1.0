import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PRELIMINARY_GROUPS, PRELIMINARY_ROUND, STATIC_DATA_PATHS } from "@shared/constants";
import { currentTimestamp } from "@shared/date";
import { canEditPlayer, canEditTournament, canManageGlobalData } from "@shared/access";
import { buildNoticesData, sortNotices } from "@shared/notices";
import type {
  MatchRecord,
  NoticeEntry,
  PartsData,
  PendingLoginCredential,
  PlayerRecord,
  RatingState,
  RatingStateDocument,
  ScheduledMatch,
  StatisticsTopNSettings,
  TournamentBeyEntries,
  TournamentRecord,
  WorkspaceAccess,
} from "@shared/types";
import {
  buildPreliminarySchedule,
  buildPublicRatingStateData,
  buildPublicPlayersData,
  buildStaticDataFiles,
  derivePlacements,
  nextFinalsMatch,
} from "@core/index";
import type { NoticeDraftInput } from "@workspace/features/notices/types";
import type { TournamentManagersUpdateInput, TournamentUpdateInput } from "@workspace/features/tournaments/types";
import {
  applyPlayersToFirebase,
  ensurePrivateDataKeyDocument,
  loadCommittedPlayers,
} from "@workspace/lib/firebase";
import { deployStaticDataToHosting } from "@workspace/lib/hostingPublisher";
import { loadStaticPublicationStatus, loadStaticRatingHistory, loadStaticTournamentCalculation,
  commitStaticTournament, publishStaticMaster, reconcileStaticPublication, reserveStaticDraft,
  releaseStaticReservation, loadStaticEditableTournaments, loadStaticPlayers } from "@workspace/lib/staticPublicationClient";
import type { StaticTournamentRequest } from "@workspace/features/publish/types";
import { getWorkspaceFirebaseClients } from "@workspace/lib/firebase";

import { listAdminUsers } from "@workspace/lib/firebase/adminUsers";
import { commitPlayerMasterDraft } from "@workspace/lib/firebase/players";
import { prepareTournamentStaticRepublishFiles } from "@workspace/lib/tournamentStaticRepublish";
import {
  isPartsDraftDirty,
  loadPartsDraft,
  loadPublishedPartsData,
  markPartsDraftPublished,
  replacePartsDraftFromPublished,
  savePartsDraft,
} from "@workspace/lib/partsStore";
import {
  loadInitialPublishedWorkspaceData,
  loadPublishedRatingState,
  loadPublishedWorkspaceData,
} from "@workspace/lib/publishedWorkspace";
import {
  calculateRatingFallbackInWorker,
  generateStatisticsInWorker,
  recalculateWorkspaceInWorker,
} from "@workspace/lib/workspaceWorkerClient";
import {
  DEFAULT_STATISTICS_SETTINGS,
  loadStatisticsDraft,
  saveStatisticsDraft,
  statisticsSourceKey,
} from "@workspace/lib/statisticsStore";
import { loadWorkspaceDraft, saveWorkspaceDraft } from "@workspace/lib/workspaceStore";
import { loadTournamentDraft, loadTournamentDrafts, saveTournamentDraft } from "@workspace/features/tournament-drafts/firestoreDrafts";
import { parseTournamentDraft } from "@workspace/features/tournament-drafts/draftModel";
import { calculateScopedTournament } from "@workspace/features/publish/scopedTournamentCalculation";
import { buildMasterPublicationRequest, resolveMasterPublicationRevision } from "@workspace/features/publish/masterPublication";
import type { TournamentDraftSummary } from "@workspace/features/tournament-drafts/types";
import { loadActiveWorkspaceDraft, deleteMatchingWorkspaceDraft, transitionPublicationLock, loadMasterDraft, loadMasterDrafts, saveMasterDraft } from "@workspace/features/workspace-drafts/firestoreDrafts";
import { assertDraftRebase, draftTargetKey, draftPlayerRecord, playerDraftBaseKey, parseMasterDraft } from "@workspace/features/workspace-drafts/draftModel";
import type { ActiveWorkspaceDraft, DraftCleanupInput, MasterDraftCollection, MasterDraftValue, PublishedDraftBase, DraftCollection } from "@workspace/features/workspace-drafts/types";
import type {
  TournamentBundle,
  WorkspaceData,
  WorkspacePageKey,
  WorkspaceLoadState,
} from "@workspace/types/workspaceType";

import {
  EMPTY_DATA,
  createPendingFinalMatch,
  createPreliminaryMatches,
  dirtyPlayerIds,
  finalMatchKey,
  finalizedBundlesAscending,
  mergeCommittedAuthFields,
  participantKey,
  placementIdsForParticipants,
  replaceTournamentBundle,
} from "./workspaceModel";

/** 大会・お知らせの編集は端末内、公開データはHosting、Firestoreは認証・選手・鍵に限定します。 */
export function useWorkspaceController(access: WorkspaceAccess) {
  const [data, setData] = useState<WorkspaceData>(EMPTY_DATA);
  const [committedPlayers, setCommittedPlayers] = useState<PlayerRecord[]>([]);
  const [publishedRatingState, setPublishedRatingState] = useState<RatingStateDocument | null>(null);
  const [pendingCredentials, setPendingCredentials] = useState<PendingLoginCredential[]>([]);
  const [partsData, setPartsData] = useState<PartsData | null>(null);
  const [partsDirty, setPartsDirty] = useState(false);
  const [statisticsDraft, setStatisticsDraft] = useState(loadStatisticsDraft);
  const [currentPage, setCurrentPage] = useState<WorkspacePageKey>(
    import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL ? "export" : "players",
  );
  const [selectedTournamentId, setSelectedTournamentId] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [loadState, setLoadState] = useState<WorkspaceLoadState>("loading");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  // 下書きの取得時に確認したトークンだけを使い、別端末の更新を保護します。
  const [draftTokens, setDraftTokens] = useState<Record<string, string>>({});
  const [masterDraftTokens, setMasterDraftTokens] = useState<Record<string, string>>({});
  const [activeDraft, setActiveDraft] = useState<ActiveWorkspaceDraft | undefined>();
  const publishedDraftBase = useRef<PublishedDraftBase | undefined>(undefined);
  const hasPreview = !!import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL;
  // 権限チェック関数は安定した参照にして、大会フォームの再初期化を防ぎます。
  const canEditTournamentForAccess = useCallback(
    (tournament: TournamentRecord) => canEditTournament(access, tournament)
      && (!hasPreview || !activeDraft || (activeDraft["draft-kind"] === "tournament-drafts" && activeDraft["target-id"] === tournament["tournament-id"])),
    [access.uid, access.role, hasPreview, activeDraft],
  );

  /** 公開大会と同じリビジョンの計算履歴だけを復元し、異なる版の混在を防ぎます。 */
  async function restorePreviewRatingHistory(published: Pick<WorkspaceData, "cloudflare-preview-revision">) {
    const apiBaseUrl = import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL?.trim();
    if (!apiBaseUrl) return undefined;

    const revision = published["cloudflare-preview-revision"];
    if (!revision) {
      throw new Error("Cloudflare版の公開レート履歴がありません。旧データの移行を完了してください。");
    }
    const user = getWorkspaceFirebaseClients().auth.currentUser;
    if (!user) throw new Error("計算履歴の復元には管理者ログインが必要です。");
    const token = await user.getIdToken();
    return loadStaticRatingHistory(apiBaseUrl, token, revision);
  }

  /** Cloudflare版は確定済みの管理用原本も復元し、旧R2へフォールバックしません。 */
  async function loadConfirmedWorkspace() {
    if (!hasPreview) return loadInitialPublishedWorkspaceData(ensurePrivateDataKeyDocument);
    const baseUrl = import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL?.trim();
    const user = getWorkspaceFirebaseClients().auth.currentUser;
    if (!baseUrl || !user || user.uid !== access.uid) throw new Error("管理者ログインを確認してください。");
    const token = await user.getIdToken();
    const before = await loadStaticPublicationStatus(baseUrl, token);
    if (before.status !== "published") throw new Error("公開状態を照合してください。");
    const initial = await loadInitialPublishedWorkspaceData(ensurePrivateDataKeyDocument);
    if (initial.state !== "ready" || initial.data["cloudflare-preview-revision"] !== before.revision) throw new Error("確定公開版が一致しません。");
    const tournaments = await loadStaticEditableTournaments(baseUrl, token, before.revision, initial.data.tournaments);
    const after = await loadStaticPublicationStatus(baseUrl, token);
    if (after.status !== "published" || after.revision !== before.revision) throw new Error("公開版が変更されました。再読み込みしてください。");
    return { state: "ready" as const, data: { ...initial.data, tournaments } };
  }

  /** 固定済み大会下書きの内容と対象revisionを使い、計算・確定へ同一申請を送ります。 */
  function staticTournamentProposal(bundle: TournamentBundle, revision: number, tournamentRevision: number, draftToken: string): StaticTournamentRequest {
    return { "expected-revision": revision, "expected-tournament-revision": tournamentRevision, "draft-token": draftToken,
      tournament: { ...bundle.tournament, revision: tournamentRevision + 1 }, matches: bundle.matches };
  }

  /** 編集したデータでなく、読み込んだ公開済み原本から比較値を取得します。 */
  async function currentDraftTargetKey(kind: DraftCollection, id: string, revision: number): Promise<string | undefined> {
    if (kind === "player-drafts") return undefined;
    const base = publishedDraftBase.current;
    if (!base || base.revision !== revision) throw new Error("一時保存の基準を読み直してください。");
    return draftTargetKey({ kind, id, base });
  }

  /** Cloudflare版は公開済み選手だけを復元する。認証連携のための旧Firestore原本は通常読取に使わない。 */
  async function loadConfirmedPlayers(revision?: number): Promise<PlayerRecord[]> {
    if (!hasPreview) return loadCommittedPlayers();
    const baseUrl = import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL?.trim();
    const user = getWorkspaceFirebaseClients().auth.currentUser;
    if (!baseUrl || !user || user.uid !== access.uid || !revision) throw new Error("確定選手の公開基準を確認してください。");
    return loadStaticPlayers(baseUrl, await user.getIdToken(), revision, access);
  }

  /** 読取途中の公開切替を検出し、異なる版の選手・大会・パーツを基準として保存しない。 */
  async function assertConfirmedRevision(revision: number): Promise<void> {
    if (!hasPreview) return;
    const state = await handleLoadCloudflarePreviewStatus();
    if (state.status !== "published" || state.revision !== revision || state["published-revision"] !== revision) {
      throw new Error("読み込み中に公開版が変更されました。再読み込みしてください。");
    }
  }

  async function refreshData() {
    setError("");
    setStatus("");
    setLoadState("loading");
    setIsLoading(true);
    try {
      // IndexedDB下書きの有無を先に確認し、初回起動と復元を区別します。
      const [legacyPlayers, localDraft, legacyPublishedRatingState, initialServerDraft] = await Promise.all([
        hasPreview ? Promise.resolve([]) : loadCommittedPlayers(),
        loadWorkspaceDraft(access.uid, canManageGlobalData(access)),
        hasPreview ? Promise.resolve(null) : loadPublishedRatingState().catch(() => null),
        hasPreview ? loadActiveWorkspaceDraft(access.uid) : Promise.resolve(undefined),
      ]);

      // 公開済みの候補と一致する下書きだけを復旧時に削除します。
      let serverDraft = initialServerDraft;
      setActiveDraft(serverDraft);
      // 先行するブラウザの予約中は再読込でも下書きロックを解除しません。
      if (hasPreview && serverDraft?.["is-publishing"] && serverDraft["commit-started"] === false) {
        const state = await handleLoadCloudflarePreviewStatus();
        if (state["publication-reserved"]) throw new Error("別の公開処理が進行中です。時間をおいて再読み込みしてください。");
        await transitionPublicationLock({ uid: access.uid, collection: serverDraft["draft-kind"],
          id: serverDraft["target-id"], expected: serverDraft.document }, "release");
        serverDraft = await loadActiveWorkspaceDraft(access.uid);
        setActiveDraft(serverDraft);
      }
      if (hasPreview && serverDraft) {
        const state = await handleLoadCloudflarePreviewStatus();
        // 最新候補が別管理者のものでも、本人の配信成功記録で復旧できます。
        const receipt = state["published-draft-receipt"];
        const confirmed = receipt ?? (state.status === "published" && state["published-revision"] === state.revision ? state : undefined);
        const isMatchingMaster = serverDraft["draft-kind"] !== "tournament-drafts"
          && !!resolveMasterPublicationRevision(serverDraft, state)?.isPublished;
        const isPublishedTournament = serverDraft["draft-kind"] === "tournament-drafts" && !!confirmed
          && confirmed.revision <= state["published-revision"]
          && confirmed.revision > serverDraft.document["base-revision"]
          && confirmed["draft-target-id"] === serverDraft["target-id"]
          && confirmed["draft-token"] === serverDraft.document["draft-token"];
        if (isPublishedTournament || isMatchingMaster) {
          const result = await deleteMatchingWorkspaceDraft({
            uid: access.uid, collection: serverDraft["draft-kind"],
            id: serverDraft["target-id"], expected: serverDraft.document, allowPublishing: true,
          });
          // 削除と並行して別端末が保存した場合も、最新の下書きを取得します。
          serverDraft = await loadActiveWorkspaceDraft(access.uid);
          setActiveDraft(serverDraft);
          if (result === "changed" && !serverDraft) throw new Error("一時保存が変更されました。再読み込みしてください。");
        }
      }

      let committed = legacyPlayers;
      let currentPublishedRatingState = legacyPublishedRatingState;
      let loadedData: WorkspaceData;
      let resolvedLoadState: WorkspaceLoadState = "ready";
      let allowInitialParts = false;

      if (localDraft && !hasPreview) {
        loadedData = {
          ...localDraft,
          players: mergeCommittedAuthFields(localDraft.players, committed),
        };
      } else {
        const initial = await loadConfirmedWorkspace();
        if (initial.state === "empty") {
          // 大会一覧とレートの両方が404だった場合のみ、正常な初期状態です。
          resolvedLoadState = "empty";
          allowInitialParts = true;
          loadedData = await recalculateWorkspaceInWorker({
            ...EMPTY_DATA,
            players: committed,
          });
        } else {
          const replayHistory = await restorePreviewRatingHistory(initial.data);
          if (hasPreview) {
            committed = await loadConfirmedPlayers(initial.data["cloudflare-preview-revision"]);
            currentPublishedRatingState = initial.data["rating-state"];
          }
          loadedData = {
            players: committed,
            "rating-replay-history": replayHistory,
            tournaments: initial.data.tournaments,
            notices: initial.data.notices,
            "rating-state": initial.data["rating-state"],
            "cloudflare-preview-revision": initial.data["cloudflare-preview-revision"],
          };
        }
      }

      // パーツも正常に読み込めてから管理画面と自動保存を解放します。
      let loadedParts = hasPreview && !allowInitialParts ? await loadPublishedPartsData() : await loadPartsDraft(allowInitialParts);
      // 公開済み原本は下書き適用前に保持し、再保存しても比較元を上書きしません。
      const revision = loadedData["cloudflare-preview-revision"] ?? 0;
      await assertConfirmedRevision(revision);
      const nextBase: PublishedDraftBase = { revision, data: loadedData, parts: loadedParts };
      let didRebase = false;
      if (hasPreview && serverDraft && serverDraft.document["base-revision"] !== revision) {
        const kind = serverDraft["draft-kind"];
        const id = serverDraft["target-id"];
        // 配信中に異なる版の静的JSONが混ざった場合は基準を書き換えません。
        const state = await handleLoadCloudflarePreviewStatus();
        if (state.status !== "published" || state.revision !== revision || state["published-revision"] !== revision || state["publication-reserved"]) {
          throw new Error("別の公開処理が進行中です。時間をおいて再読み込みしてください。");
        }
        const targetKey = kind === "player-drafts" ? undefined : await draftTargetKey({ kind, id, base: nextBase });
        const playerDraft = kind === "player-drafts" ? parseMasterDraft(serverDraft.document, id, kind).value : undefined;
        const currentPlayer = committed.find(player => player["management-id"] === id);
        const isPlayerBaseMatching = playerDraft?.kind === "player"
          && playerDraftBaseKey(currentPlayer) === playerDraft["base-player-key"]
          && [currentPlayer, playerDraft.player].every(player => !player || canEditPlayer(access, player));
        assertDraftRebase({ draft: serverDraft, revision, targetKey, isPlayerBaseMatching });
        let saved;
        if (kind === "tournament-drafts") {
          const { bundle } = parseTournamentDraft(serverDraft.document, id);
          const current = loadedData.tournaments.find(item => item.tournament["tournament-id"] === id);
          if (!canEditTournament(access, bundle.tournament) || (current && !canEditTournament(access, current.tournament))) {
            throw new Error("一時保存した大会の編集権限がありません。");
          }
          saved = await saveTournamentDraft({ uid: access.uid, bundle, baseRevision: revision,
            baseTargetKey: targetKey, expectedToken: serverDraft.document["draft-token"] });
        } else {
          if (kind !== "player-drafts") assertCanManageGlobal();
          const { value } = parseMasterDraft(serverDraft.document, id, kind);
          saved = await saveMasterDraft({ uid: access.uid, collection: kind, id, value, baseRevision: revision,
            baseTargetKey: targetKey, expectedToken: serverDraft.document["draft-token"] });
        }
        serverDraft = { "draft-kind": kind, "target-id": id, document: saved };
        didRebase = true;
      }
      // Cloudflare版では端末の古い大会編集よりFirestoreの一時保存を優先します。
      setActiveDraft(serverDraft);
      setDraftTokens({});
      setMasterDraftTokens({});
      if (serverDraft?.["draft-kind"] === "tournament-drafts") {
        const id = serverDraft["target-id"];
        const item = parseTournamentDraft(serverDraft.document, id);
        const existing = loadedData.tournaments.find(bundle => bundle.tournament["tournament-id"] === id);
        const canRestore = canEditTournament(access, item.bundle.tournament)
          && (!existing || canEditTournament(access, existing.tournament));
        if (!canRestore) throw new Error("一時保存した大会の編集権限がありません。");
        if (item.document["base-revision"] !== (loadedData["cloudflare-preview-revision"] ?? 0)) {
          throw new Error("一時保存の公開基準が変更されています。下書きは保持しています。");
        }
        loadedData = await recalculateWorkspaceInWorker(existing
          ? replaceTournamentBundle(loadedData, item.bundle)
          : { ...loadedData, tournaments: [item.bundle, ...loadedData.tournaments] });
        setDraftTokens({ [id]: item.document["draft-token"] });
        setSelectedTournamentId(id);
        setCurrentPage("matches");
      }
      if (serverDraft && serverDraft["draft-kind"] !== "tournament-drafts") {
        const kind = serverDraft["draft-kind"];
        const id = serverDraft["target-id"];
        const { document, value } = parseMasterDraft(serverDraft.document, id, kind);
        if (document["base-revision"] !== (loadedData["cloudflare-preview-revision"] ?? 0)) {
          throw new Error("一時保存の公開基準が変更されています。下書きは保持しています。");
        }
        if (kind !== "player-drafts" && !canManageGlobalData(access)) throw new Error("編集権限がありません。");
        if (value.kind === "player") {
          const original = committed.find(player => player["management-id"] === id);
          const isCommittedDraft = !!serverDraft["commit-started"] && !!value.player
            && playerDraftBaseKey(original) === playerDraftBaseKey(value.player);
          if (!isCommittedDraft && playerDraftBaseKey(original) !== value["base-player-key"]) throw new Error("確定選手情報が変更されています。");
          if ([original, value.player].some(player => !!player && !canEditPlayer(access, player))) throw new Error("選手の編集権限がありません。");
          const players = loadedData.players.filter(player => player["management-id"] !== id);
          if (value.player) players.push(draftPlayerRecord(value.player));
          else if (original?.["firebase-uid"] || loadedData.tournaments.some(bundle => bundle.matches.some(match => Object.values(match).includes(id)))) throw new Error("使用済み選手は削除できません。");
          players.sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
          loadedData = await recalculateWorkspaceInWorker({ ...loadedData, players });
        } else if (value.kind === "parts") {
          loadedParts = value.parts;
        } else {
          const notices = loadedData.notices.filter(notice => notice["notice-id"] !== id);
          if (value.notice) notices.push(value.notice);
          loadedData = { ...loadedData, notices: sortNotices(notices) };
        }
        setMasterDraftTokens({ [`${kind}:${id}`]: document["draft-token"] });
        setCurrentPage(value.kind === "player" ? "players" : value.kind === "parts" ? "parts" : "notices");
      }
      if (hasPreview) {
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
      if (hasPreview) publishedDraftBase.current = nextBase;
      setLoadState(resolvedLoadState);
      if (didRebase) setStatus("編集対象が変更されていないため、一時保存を最新の公開基準へ更新しました。「公開情報を更新」から再実行できます。");
    } catch (caughtError) {
      // 以前のデータや空の初期値を勝手に上書きせず、画面操作を停止します。
      setLoadState("failed");
      setError(caughtError instanceof Error ? caughtError.message : "データを取得できませんでした。");
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void refreshData();
  }, []);

  useEffect(() => {
    const canSaveDraft = !isLoading
      && (loadState === "ready" || loadState === "empty");
    if (!canSaveDraft) {
      return;
    }
    void saveWorkspaceDraft(access.uid, data).catch((caughtError) => {
      setError(caughtError instanceof Error ? caughtError.message : "端末内へ自動保存できませんでした。");
    });
  }, [data, isLoading, loadState, access.uid]);

  // 読み込み直後にレート状態が未作成の場合だけ、Workerで暫定値を計算します。
  // 入力が切り替わったら古い計算を中断して結果の混入を防ぎます。
  const [fallbackRatingStates, setFallbackRatingStates] = useState<Record<string, RatingState>>({});
  useEffect(() => {
    const isDataReady = loadState === "ready" || loadState === "empty";
    if (!isDataReady || data["rating-state"]) {
      setFallbackRatingStates({});
      return;
    }
    const controller = new AbortController();
    void calculateRatingFallbackInWorker(
      data.players, data.tournaments, controller.signal,
    ).then((states) => {
      if (!controller.signal.aborted) {
        setFallbackRatingStates(states);
      }
    }).catch((caughtError) => {
      if (!controller.signal.aborted) {
        setError(caughtError instanceof Error ? caughtError.message : "暫定レートを計算できませんでした。");
      }
    });
    return () => controller.abort();
  }, [data.players, data.tournaments, data["rating-state"], loadState]);
  const currentRatingStates: Record<string, RatingState> =
    data["rating-state"]?.players ?? fallbackRatingStates;

  const usedPartIds = useMemo(() => {
    const ids = new Set<string>();
    for (const bundle of data.tournaments) {
      for (const beys of Object.values(bundle.tournament["bey-entries"] ?? {})) {
        for (const bey of beys) {
          for (const partId of bey.parts) {
            ids.add(partId);
          }
        }
      }
    }
    return ids;
  }, [data.tournaments]);

  const unsyncedPlayerIds = useMemo(() => {
    return dirtyPlayerIds(data.players, committedPlayers);
  }, [data.players, committedPlayers]);

  const protectedPlayerIds = useMemo(() => {
    const playerIds = new Set<string>();
    for (const bundle of data.tournaments) {
      for (const playerId of bundle.tournament["participant-ids"]) {
        playerIds.add(playerId);
      }
    }
    return playerIds;
  }, [data.tournaments]);

  const currentStatisticsSourceKey = useMemo(() => {
    return partsData ? statisticsSourceKey(data.tournaments, partsData) : "";
  }, [data.tournaments, partsData]);

  async function runBusy(action: () => Promise<void>, successMessage: string) {
    setError("");
    setStatus("");
    setIsBusy(true);
    try {
      await action();
      setStatus(successMessage);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "処理を完了できませんでした。");
      throw caughtError;
    } finally {
      setIsBusy(false);
    }
  }

  /** Cloudflare版の本人専用下書きへ保存し、確定マスターは変更しません。 */
  async function persistMasterDraft(kind: MasterDraftCollection, id: string, value: MasterDraftValue) {
    if (!hasPreview) throw new Error("Cloudflare版専用の一時保存です。");
    if (kind !== "player-drafts") assertCanManageGlobal();
    if (activeDraft && (activeDraft["draft-kind"] !== kind || activeDraft["target-id"] !== id)) throw new Error("別の一時保存を確定または破棄してください。");
    const key = `${kind}:${id}`;
    const saved = await saveMasterDraft({
      uid: access.uid, collection: kind, id, value,
      baseRevision: data["cloudflare-preview-revision"] ?? 0,
      baseTargetKey: await currentDraftTargetKey(kind, id, data["cloudflare-preview-revision"] ?? 0),
      expectedToken: masterDraftTokens[key],
    });
    setMasterDraftTokens(current => ({ ...current, [key]: saved["draft-token"] }));
    setActiveDraft({ "draft-kind": kind, "target-id": id, document: saved });
  }

  /** 一覧にはパスワードや原本を渡さず、復元先を明示的に選択します。 */
  async function handleLoadMasterDrafts(kind: MasterDraftCollection): Promise<TournamentDraftSummary[]> {
    if (!hasPreview) throw new Error("Cloudflare版専用の一時保存です。");
    if (kind !== "player-drafts") assertCanManageGlobal();
    const drafts = await loadMasterDrafts(access.uid, kind);
    return drafts.map(({ document, value }) => {
      const id = document["record-id"];
      let name = "パーツマスター";
      let heldOn = "";
      if (value.kind === "player") name = value.player?.["player-name"] ?? `削除予定：${id}`;
      if (value.kind === "notice") {
        name = value.notice?.title ?? `削除予定：${id}`;
        heldOn = value.notice?.["published-on"] ?? "";
      }
      return { id, name, heldOn, savedAt: document["saved-at"], token: document["draft-token"] };
    });
  }

  /** 選んだ1件だけを復元します。基準版や権限が変わっていれば上書きしません。 */
  async function handleRestoreMasterDraft(kind: MasterDraftCollection, summary: TournamentDraftSummary) {
    if (!hasPreview) throw new Error("Cloudflare版専用の一時保存です。");
    if (kind !== "player-drafts") assertCanManageGlobal();
    await runBusy(async () => {
      const { document, value } = await loadMasterDraft(access.uid, kind, summary.id);
      const isCurrent = document["draft-token"] === summary.token;
      if (!isCurrent) throw new Error("別端末で一時保存が更新されました。一覧を再取得してください。");
      const isMatchingBase = document["base-revision"] === (data["cloudflare-preview-revision"] ?? 0);
      if (!isMatchingBase) throw new Error("公開リビジョンの異なる一時保存です。最新公開情報との照合が必要です。");
      if (value.kind === "player") {
        const latestPlayers = await loadConfirmedPlayers(document["base-revision"]);
        await assertConfirmedRevision(document["base-revision"]);
        const committed = latestPlayers.find(player => player["management-id"] === summary.id);
        const local = data.players.find(player => player["management-id"] === summary.id);
        const localCommitted = committedPlayers.find(player => player["management-id"] === summary.id);
        const baseKey = value["base-player-key"];
        const isMatchingPlayer = playerDraftBaseKey(committed) === baseKey && playerDraftBaseKey(localCommitted) === baseKey;
        if (!isMatchingPlayer) throw new Error("確定選手情報が変更されています。再読込して最新情報を確認してください。");
        const targets = [committed, local, value.player];
        const hasForbiddenPlayer = targets.some(player => !!player && !canEditPlayer(access, player));
        if (hasForbiddenPlayer) throw new Error("この選手の編集権限がありません。");
        const hasProtectedDeletion = !value.player && (protectedPlayerIds.has(summary.id) || !!committed?.["firebase-uid"] || !!local?.["firebase-uid"]);
        if (hasProtectedDeletion) throw new Error("参加履歴またはログイン登録がある選手は削除できません。");
        const players = data.players.filter(player => player["management-id"] !== summary.id);
        if (value.player) {
          const restored = draftPlayerRecord(value.player);
          // 認証UIDと所有者は確定マスターを信頼します。
          restored["firebase-uid"] = committed?.["firebase-uid"] ?? "";
          if (committed) {
            if (committed["created-by-uid"]) restored["created-by-uid"] = committed["created-by-uid"];
            else delete restored["created-by-uid"];
          } else {
            restored["created-by-uid"] = access.uid;
          }
          players.push(restored);
        }
        players.sort((left, right) => left["management-id"].localeCompare(right["management-id"]));
        setData(await recalculateWorkspaceInWorker({ ...data, players }));
        // 復元した選手には以前のセッションのパスワードを引き継ぎません。
        setPendingCredentials(current => current.filter(credential => credential["player-id"] !== summary.id));
      } else if (value.kind === "parts") {
        const restoredIds = new Set(value.parts.parts.map(part => part["part-id"]));
        const hasMissingUsedPart = [...usedPartIds].some(id => !restoredIds.has(id));
        if (hasMissingUsedPart) throw new Error("使用済みパーツが不足しています。現在のマスターを確認してください。");
        setPartsData(savePartsDraft(value.parts, value.parts["updated-at"]));
        setPartsDirty(true);
      } else {
        setData(current => {
          const notices = current.notices.filter(notice => notice["notice-id"] !== summary.id);
          if (value.notice) notices.push(value.notice);
          return { ...current, notices: sortNotices(notices) };
        });
      }
      setMasterDraftTokens(current => ({ ...current, [`${kind}:${summary.id}`]: summary.token }));
    }, "Firestoreの一時保存を復元しました。");
  }

  async function handleSavePlayerDraft(
    player: PlayerRecord,
    credential: PendingLoginCredential | null,
  ): Promise<void> {
    const existing = data.players.find((candidate) => {
      return candidate["management-id"] === player["management-id"];
    });
    if (existing && !canEditPlayer(access, existing)) {
      throw new Error("この選手の編集権限がありません。");
    }
    const ownedPlayer: PlayerRecord = { ...player };
    if (existing) {
      // 旧選手は所有者未設定のまま保持し、勝手に作成者を付け替えません。
      if (!existing["created-by-uid"]) {
        delete ownedPlayer["created-by-uid"];
      } else {
        ownedPlayer["created-by-uid"] = existing["created-by-uid"];
      }
    } else {
      ownedPlayer["created-by-uid"] = access.uid;
    }
    await runBusy(async () => {
      const hasExistingPlayer = !!existing;
      const players = hasExistingPlayer
        ? data.players.map((candidate) => {
            return candidate["management-id"] === player["management-id"]
              ? ownedPlayer
              : candidate;
          })
        : [...data.players, ownedPlayer];
      players.sort((left, right) => left["management-id"].localeCompare(right["management-id"]));

      // 先にWorkerで計算し、成功した下書きだけを端末へ反映します。
      const updatedData = await recalculateWorkspaceInWorker({ ...data, players });
      if (hasPreview) {
        const committed = committedPlayers.find(item => item["management-id"] === player["management-id"]);
        await persistMasterDraft("player-drafts", player["management-id"], {
          kind: "player", "base-player-key": playerDraftBaseKey(committed), player: draftPlayerRecord(ownedPlayer),
        });
      }
      setData(updatedData);
      setPendingCredentials((current) => {
        const withoutPlayer = current.filter((item) => item["player-id"] !== player["management-id"]);
        return credential ? [...withoutPlayer, credential] : withoutPlayer;
      });
    }, hasPreview ? "選手情報をFirestoreへ一時保存しました。確定マスターは未更新です。" : "選手変更を端末内へ保存しました。Firestoreにはまだ反映していません。");
  }

  async function handleDeletePlayerDraft(playerId: string): Promise<void> {
    if (protectedPlayerIds.has(playerId)) {
      setError("過去大会への参加履歴がある選手は削除できません。大会参加候補から外す設定で対応してください。");
      return;
    }
    const target = data.players.find((player) => player["management-id"] === playerId);
    if (!target) {
      return;
    }
    if (!canEditPlayer(access, target)) {
      throw new Error("この選手を削除する権限がありません。");
    }
    if (!!target["firebase-uid"]) {
      setError("ログインアカウント発行済みの選手は削除できません。ログイン無効化で対応してください。");
      return;
    }

    const wasCommitted = committedPlayers.some((player) => {
      return player["management-id"] === playerId;
    });
    const message = wasCommitted
      ? `${target["player-name"]} を削除予定にしました。「Firestoreに反映」でクラウド側も削除されます。公開JSONは次の「公開」で更新されます。`
      : `${target["player-name"]} を端末内の下書きから削除しました。`;
    await runBusy(async () => {
      const updatedData = await recalculateWorkspaceInWorker({
        ...data,
        players: data.players.filter((player) => player["management-id"] !== playerId),
      });
      if (hasPreview) {
        const committed = committedPlayers.find(item => item["management-id"] === playerId);
        await persistMasterDraft("player-drafts", playerId, {
          kind: "player", "base-player-key": playerDraftBaseKey(committed), player: null,
        });
      }
      setData(updatedData);
      setPendingCredentials((current) => {
        return current.filter((credential) => credential["player-id"] !== playerId);
      });
    }, hasPreview ? "選手の削除予定をFirestoreへ一時保存しました。" : message);
  }

  async function handleApplyPlayers(): Promise<void> {
    if (hasPreview) {
      setError("Cloudflare版の個別確定処理は準備中です。");
      return;
    }
    if (!unsyncedPlayerIds.length) {
      setStatus("Firestoreへ反映する選手変更はありません。");
      return;
    }
    // 権限チェック後にだけ認証アカウントの発行やFirestore書込みを開始します。
    for (const playerId of unsyncedPlayerIds) {
      const player = data.players.find((candidate) => candidate["management-id"] === playerId)
        ?? committedPlayers.find((candidate) => candidate["management-id"] === playerId);
      if (player && !canEditPlayer(access, player)) {
        throw new Error(`選手 ${playerId} の編集権限がありません。`);
      }
    }
    await runBusy(async () => {
      const updatedPlayers = await applyPlayersToFirebase(
        data.players,
        committedPlayers,
        unsyncedPlayerIds,
        pendingCredentials,
        protectedPlayerIds,
      );

      // Firebaseの更新結果からレートを計算し終えてから下書きへ反映します。
      const updatedData = await recalculateWorkspaceInWorker({
        ...data,
        players: updatedPlayers,
      });
      setCommittedPlayers(updatedPlayers);
      setPendingCredentials((current) => {
        const syncedIds = new Set(unsyncedPlayerIds);
        return current.filter((credential) => !syncedIds.has(credential["player-id"]));
      });
      setData(updatedData);
    }, `${unsyncedPlayerIds.length}件の選手変更をFirestoreへ反映しました。`);
  }

  /** 画面の非表示に依存せず、全更新経路で権限を強制します。 */
  function assertCanEditTournament(tournament: TournamentRecord): void {
    if (hasPreview && activeDraft && (activeDraft["draft-kind"] !== "tournament-drafts" || activeDraft["target-id"] !== tournament["tournament-id"])) {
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

  /** 選択中の大会だけをFirestoreへ一時保存します。未確定大会も対象です。 */
  async function handleSaveTournamentDraft() {
    const bundle = data.tournaments.find(item => item.tournament["tournament-id"] === selectedTournamentId);
    if (!bundle) {
      setError("一時保存する大会を選択してください。");
      return;
    }
    await runBusy(async () => {
      assertCanEditTournament(bundle.tournament);
      const saved = await saveTournamentDraft({
        uid: access.uid,
        bundle,
        baseRevision: data["cloudflare-preview-revision"] ?? 0,
        baseTargetKey: await currentDraftTargetKey("tournament-drafts", selectedTournamentId, data["cloudflare-preview-revision"] ?? 0),
        expectedToken: draftTokens[selectedTournamentId],
      });
      setDraftTokens(current => ({ ...current, [selectedTournamentId]: saved["draft-token"] }));
      setActiveDraft({ "draft-kind": "tournament-drafts", "target-id": selectedTournamentId, document: saved });
    }, "大会情報をFirestoreへ一時保存しました。公開は行っていません。");
  }

  /** 本人の下書き一覧を取得し、復元する大会を選択できるようにします。 */
  async function handleLoadTournamentDrafts(): Promise<TournamentDraftSummary[]> {
    const drafts = await loadTournamentDrafts(access.uid);
    return drafts.map(item => ({
      id: item.document["tournament-id"],
      name: item.bundle.tournament["tournament-name"],
      heldOn: item.bundle.tournament["held-on"],
      savedAt: item.document["saved-at"],
      token: item.document["draft-token"],
    }));
  }

  /** 選択した1大会だけを復元し、他の端末入力は変更しません。 */
  async function handleRestoreTournamentDraft(summary: TournamentDraftSummary) {
    await runBusy(async () => {
      const item = await loadTournamentDraft(access.uid, summary.id);
      const baseRevision = data["cloudflare-preview-revision"] ?? 0;
      const isCurrentDraft = item.document["draft-token"] === summary.token;
      if (!isCurrentDraft) throw new Error("別端末で一時保存が更新されました。一覧を再取得してください。");
      const isMatchingBase = item.document["base-revision"] === baseRevision;
      if (!isMatchingBase) throw new Error("公開リビジョンの異なる一時保存です。最新公開情報との照合が必要です。");
      const tournament = item.bundle.tournament;
      const existing = data.tournaments.find(bundle => bundle.tournament["tournament-id"] === summary.id);
      assertCanEditTournament(tournament);
      if (existing) assertCanEditTournament(existing.tournament);
      const nextData = existing
        ? replaceTournamentBundle(data, item.bundle)
        : { ...data, tournaments: [item.bundle, ...data.tournaments] };
      // 復元後のレートは既存の差分計算経路を利用します。
      const restored = await recalculateWorkspaceInWorker(nextData);
      setData(restored);
      setDraftTokens(current => ({ ...current, [summary.id]: summary.token }));
      setSelectedTournamentId(summary.id);
    }, "Firestoreに一時保存した大会情報を復元しました。");
  }

  async function handleCreateTournament(bundle: TournamentBundle) {
    if (hasPreview && activeDraft) throw new Error("一時保存を確定または破棄してください。");
    const ownedBundle: TournamentBundle = {
      tournament: {
        ...bundle.tournament,
        "created-by-uid": access.uid,
        "owner-uid": access.uid,
        "manager-uids": [],
      },
      matches: bundle.matches,
    };
    await runBusy(async () => {
      const tournamentFormat = ownedBundle.tournament["tournament-format"] ?? "league-and-tournament";
      const createdBundle = tournamentFormat === "tournament-only"
        ? ensureNextFinalMatch(ownedBundle)
        : ownedBundle;
      setData((currentData) => ({
        ...currentData,
        tournaments: [createdBundle, ...currentData.tournaments],
      }));
      setSelectedTournamentId(createdBundle.tournament["tournament-id"]);
      setCurrentPage("matches");
    }, "大会の対戦構造を端末内へ作成しました。結果入力を開始できます。採用ベイは後から登録できます。");
  }

  /**
   * スーパー管理者だけが大会の主担当を移管し、共同管理者を変更できます。
   * 作成者UIDは改変せず、選手・試合・レート計算にも影響させません。
   */
  async function handleUpdateTournamentManagers(input: TournamentManagersUpdateInput): Promise<void> {
    assertCanManageGlobal();
    const existing = data.tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === input["tournament-id"];
    });
    if (!existing) {
      throw new Error("対象の大会が見つかりません。");
    }
    const isValidOwner = !!input["owner-uid"];
    const hasDuplicateManagers = new Set(input["manager-uids"]).size !== input["manager-uids"].length;
    const includesOwner = input["manager-uids"].includes(input["owner-uid"]);
    if (!isValidOwner || hasDuplicateManagers || includesOwner) {
      throw new Error("主担当と共同管理者の指定に重複または不正な値があります。");
    }

    await runBusy(async () => {
      const users = await listAdminUsers();
      const enabledUids = new Set(users.filter((user) => user.enabled).map((user) => user.uid));
      const isValidSelection = enabledUids.has(input["owner-uid"])
        && input["manager-uids"].every((uid) => enabledUids.has(uid));
      if (!isValidSelection) {
        throw new Error("有効な管理者アカウントだけを指定してください。");
      }
      const updatedTournament: TournamentRecord = {
        ...existing.tournament,
        "owner-uid": input["owner-uid"],
        "manager-uids": [...input["manager-uids"]],
        "updated-at": currentTimestamp(),
        revision: existing.tournament.revision + 1,
      };
      setData((currentData) => replaceTournamentBundle(currentData, {
        tournament: updatedTournament,
        matches: existing.matches,
      }));
    }, "大会の主担当・共同管理者を更新しました。公開済み大会は次回の公開時に反映されます。");
  }

  async function handleUpdateTournament(input: TournamentUpdateInput) {
    const targetBundle = data.tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === input["tournament-id"];
    });
    if (!targetBundle) {
      throw new Error("修正対象の大会が見つかりません。");
    }
    assertCanEditTournament(targetBundle.tournament);

    const participantsChanged = participantKey(targetBundle.tournament["participant-ids"])
      !== participantKey(input["participant-ids"]);
    const currentTournamentFormat = targetBundle.tournament["tournament-format"] ?? "league-and-tournament";
    const formatChanged = currentTournamentFormat !== input["tournament-format"];
    const seedChanged = (targetBundle.tournament["tournament-seed-player-ids"] ?? []).join(":")
      !== input["tournament-seed-player-ids"].join(":");
    const leagueCountChanged = targetBundle.tournament["preliminary-league-count"]
      !== input["preliminary-league-count"];
    const matchCountChanged = targetBundle.tournament["preliminary-match-count"]
      !== input["preliminary-match-count"]
      || JSON.stringify(targetBundle.tournament["preliminary-match-counts-by-league-size"] ?? {})
        !== JSON.stringify(input["preliminary-match-counts-by-league-size"]);
    const finalsModeChanged = targetBundle.tournament["finals-advance-mode"]
      !== input["finals-advance-mode"];
    const finalsAdvanceCountsChanged = JSON.stringify(targetBundle.tournament["finals-advance-counts"] ?? {})
      !== JSON.stringify(input["finals-advance-counts"] ?? {});
    const thirdPlaceChanged = (targetBundle.tournament["finals-third-place-match"] !== false)
      !== input["finals-third-place-match"];
    const groupAssignmentsChanged = PRELIMINARY_GROUPS.some((groupName) => {
      return (targetBundle.tournament["preliminary-groups"][groupName] ?? []).join(":")
        !== (input["preliminary-groups"][groupName] ?? []).join(":");
    });
    const structureChanged = formatChanged
      || seedChanged
      || participantsChanged
      || leagueCountChanged
      || matchCountChanged
      || finalsModeChanged
      || finalsAdvanceCountsChanged
      || thirdPlaceChanged
      || groupAssignmentsChanged;
    const dateChanged = targetBundle.tournament["held-on"] !== input["held-on"];
    let successMessage = "大会情報を端末内へ保存しました。";
    if (structureChanged) {
      successMessage = "大会形式を変更し、対戦構造を再生成しました。結果入力を開始できます。採用ベイは後から登録できます。";
    } else if (dateChanged && targetBundle.tournament["finalized-at"]) {
      successMessage = "開催日を変更し、全確定大会のレートを再計算しました。";
    }

    await runBusy(async () => {
      const timestamp = currentTimestamp();
      const wasFinalized = !!targetBundle.tournament["finalized-at"];

      if (structureChanged) {
        const retainedBeyEntries: TournamentBeyEntries = {};
        for (const playerId of input["participant-ids"]) {
          const existingBeys = targetBundle.tournament["bey-entries"][playerId];
          if (!existingBeys) {
            continue;
          }
          retainedBeyEntries[playerId] = existingBeys.map((bey) => ({
            parts: [...bey.parts],
          }));
        }
        const resetTournament: TournamentRecord = {
          ...targetBundle.tournament,
          "tournament-name": input["tournament-name"],
          "held-on": input["held-on"],
          "participant-ids": [...input["participant-ids"]],
          "tournament-format": input["tournament-format"],
          "tournament-seed-player-ids": [...input["tournament-seed-player-ids"]],
          "preliminary-league-count": input["preliminary-league-count"],
          "preliminary-match-count": input["preliminary-match-count"],
          "preliminary-match-counts-by-league-size": structuredClone(
            input["preliminary-match-counts-by-league-size"],
          ),
          "grants-next-placement-rating-protection": input["grants-next-placement-rating-protection"],
          "finals-advance-mode": input["finals-advance-mode"],
          "finals-advance-counts": input["finals-advance-counts"],
          "finals-third-place-match": input["finals-third-place-match"],
          "collect-bey-data": input["collect-bey-data"],
          "preliminary-groups": Object.fromEntries(
            PRELIMINARY_GROUPS.map((groupName) => [
              groupName,
              [...(input["preliminary-groups"][groupName] ?? [])],
            ]),
          ),
          "group-janken-orders": {},
          "confirmed-preliminary-rankings": {},
          "preliminary-finalized-at": "",
          "placement-player-ids": [],
          "bey-entries": retainedBeyEntries,
          "public-ratings": undefined,
          "finalized-at": "",
          "updated-at": timestamp,
          revision: targetBundle.tournament.revision + 1,
        };
        const baseResetBundle: TournamentBundle = {
          tournament: resetTournament,
          matches: createPreliminaryMatches(resetTournament, timestamp),
        };
        const resetBundle = input["tournament-format"] === "tournament-only"
          ? ensureNextFinalMatch(baseResetBundle)
          : baseResetBundle;
        let nextData = replaceTournamentBundle(data, resetBundle);
        if (wasFinalized) {
          nextData = await recalculateWorkspaceInWorker(nextData);
        }
        setData(nextData);
        setSelectedTournamentId(resetTournament["tournament-id"]);
        setCurrentPage("matches");
        return;
      }

      const updatedTournament: TournamentRecord = {
        ...targetBundle.tournament,
        "tournament-name": input["tournament-name"],
        "held-on": input["held-on"],
        "participant-ids": [...input["participant-ids"]],
        "tournament-format": input["tournament-format"],
        "tournament-seed-player-ids": [...input["tournament-seed-player-ids"]],
        "preliminary-league-count": input["preliminary-league-count"],
        "preliminary-match-count": input["preliminary-match-count"],
        "preliminary-match-counts-by-league-size": structuredClone(
          input["preliminary-match-counts-by-league-size"],
        ),
        "grants-next-placement-rating-protection": input["grants-next-placement-rating-protection"],
        "finals-advance-mode": input["finals-advance-mode"],
          "finals-advance-counts": input["finals-advance-counts"],
          "finals-third-place-match": input["finals-third-place-match"],
          "collect-bey-data": input["collect-bey-data"],
        "placement-player-ids": placementIdsForParticipants(
          input["placement-player-ids"],
          input["participant-ids"],
        ),
        "updated-at": timestamp,
        revision: targetBundle.tournament.revision + 1,
      };
      let nextData = replaceTournamentBundle(data, {
        tournament: updatedTournament,
        matches: targetBundle.matches,
      });
      if (wasFinalized && dateChanged) {
        nextData = await recalculateWorkspaceInWorker(nextData);
      }
      setData(nextData);
    }, successMessage);
  }

  async function handleSaveBeyTournament(tournament: TournamentRecord) {
    await runBusy(async () => {
      const existingBundle = data.tournaments.find((bundle) => {
        return bundle.tournament["tournament-id"] === tournament["tournament-id"];
      });
      if (!existingBundle) {
        throw new Error("大会が見つかりません。");
      }
      assertCanEditTournament(existingBundle.tournament);
      const updatedTournament: TournamentRecord = {
        ...tournament,
        "created-by-uid": existingBundle.tournament["created-by-uid"],
        "updated-at": currentTimestamp(),
        revision: tournament.revision + 1,
      };
      setData((currentData) => replaceTournamentBundle(currentData, {
        tournament: updatedTournament,
        matches: existingBundle.matches,
      }));
    }, tournament["finalized-at"]
      ? "採用ベイを修正しました。レート再計算は不要です。次回公開時に月別JSONへ反映します。"
      : "採用ベイを端末内へ保存しました。");
  }

  async function handleDeleteTournament(bundle: TournamentBundle) {
    const existing = data.tournaments.find((candidate) => {
      return candidate.tournament["tournament-id"] === bundle.tournament["tournament-id"];
    });
    if (!existing) {
      throw new Error("大会が見つかりません。");
    }
    assertCanEditTournament(existing.tournament);
    await runBusy(async () => {
      const wasFinalized = !!existing.tournament["finalized-at"];
      let nextData: WorkspaceData = {
        ...data,
        tournaments: data.tournaments.filter((candidate) => {
          return candidate.tournament["tournament-id"] !== bundle.tournament["tournament-id"];
        }),
      };
      if (wasFinalized) {
        nextData = await recalculateWorkspaceInWorker(nextData);
      }
      setData(nextData);
      if (selectedTournamentId === bundle.tournament["tournament-id"]) {
        setSelectedTournamentId(nextData.tournaments.at(0)?.tournament["tournament-id"] ?? "");
      }
    }, bundle.tournament["finalized-at"]
      ? "大会を削除し、全確定大会のレートを再計算しました。"
      : "未確定大会を削除しました。");
  }

  function ensureNextFinalMatch(bundle: TournamentBundle): TournamentBundle {
    const nextMatch = nextFinalsMatch(bundle.tournament, bundle.matches);
    if (!nextMatch) {
      return bundle;
    }
    const nextMatchKey = finalMatchKey(nextMatch);
    const hasExistingMatch = bundle.matches.some((match) => finalMatchKey(match) === nextMatchKey);
    if (hasExistingMatch) {
      return bundle;
    }
    const pendingMatch = createPendingFinalMatch(nextMatch, bundle.matches);
    return { ...bundle, matches: [...bundle.matches, pendingMatch] };
  }

  async function handleSaveMatch(tournamentId: string, match: MatchRecord) {
    await runBusy(async () => {
      const targetBundle = data.tournaments.find((bundle) => {
        return bundle.tournament["tournament-id"] === tournamentId;
      });
      if (!targetBundle) {
        throw new Error("大会が見つかりません。");
      }
      assertCanEditTournament(targetBundle.tournament);
      let updatedBundle: TournamentBundle = {
        ...targetBundle,
        matches: targetBundle.matches.map((candidate) => {
          return candidate["match-id"] === match["match-id"] ? match : candidate;
        }),
      };

      if (updatedBundle.tournament["finalized-at"]) {
        const placements = derivePlacements(updatedBundle.tournament, updatedBundle.matches);
        const expectedPlacementCount = Math.min(
          4,
          updatedBundle.tournament["participant-ids"].length,
        );
        updatedBundle = {
          ...updatedBundle,
          tournament: {
            ...updatedBundle.tournament,
            ...(placements.length === expectedPlacementCount
              ? { "placement-player-ids": placements }
              : {}),
            "updated-at": currentTimestamp(),
            revision: updatedBundle.tournament.revision + 1,
          },
        };
        const nextData = await recalculateWorkspaceInWorker(replaceTournamentBundle(data, updatedBundle));
        setData(nextData);
        return;
      }

      const tournamentFormat = updatedBundle.tournament["tournament-format"] ?? "league-and-tournament";
      const canAdvanceFinalTournament = tournamentFormat === "tournament-only"
        || !!updatedBundle.tournament["preliminary-finalized-at"];
      if (canAdvanceFinalTournament && match["round-name"] !== PRELIMINARY_ROUND) {
        updatedBundle = ensureNextFinalMatch(updatedBundle);
      }
      setData((currentData) => replaceTournamentBundle(currentData, updatedBundle));
    }, data.tournaments.find((bundle) => bundle.tournament["tournament-id"] === tournamentId)?.tournament["finalized-at"]
      ? "確定済み結果を修正し、全確定大会のレートを再計算しました。"
      : "結果を端末内へ保存しました。");
  }

  async function handleFinalizePreliminary(tournament: TournamentRecord, matches: MatchRecord[]) {
    const existing = data.tournaments.find((bundle) => {
      return bundle.tournament["tournament-id"] === tournament["tournament-id"];
    });
    if (!existing) {
      throw new Error("大会が見つかりません。");
    }
    assertCanEditTournament(existing.tournament);
    const tournamentFormat = tournament["tournament-format"] ?? "league-and-tournament";
    const successMessage = tournamentFormat === "league-only"
      ? "総当たり順位を確定しました。大会順位を確認して確定してください。"
      : "予選順位を確定し、決勝カードを作成しました。";
    await runBusy(async () => {
      const protectedTournament: TournamentRecord = {
        ...tournament,
        "created-by-uid": existing.tournament["created-by-uid"],
      };
      let updatedBundle: TournamentBundle = { tournament: protectedTournament, matches };
      updatedBundle = ensureNextFinalMatch(updatedBundle);
      setData((currentData) => replaceTournamentBundle(currentData, updatedBundle));
    }, successMessage);
  }

  async function handleFinalizeTournament(bundle: TournamentBundle) {
    const existing = data.tournaments.find((candidate) => {
      return candidate.tournament["tournament-id"] === bundle.tournament["tournament-id"];
    });
    if (!existing) {
      throw new Error("大会が見つかりません。");
    }
    assertCanEditTournament(existing.tournament);
    await runBusy(async () => {
      const placements = derivePlacements(existing.tournament, existing.matches);
      const expectedPlacementCount = Math.min(
        4,
        existing.tournament["participant-ids"].length,
      );
      if (placements.length !== expectedPlacementCount) {
        throw new Error("決勝トーナメントの結果を確認してください。");
      }
      const timestamp = currentTimestamp();
      const finalizedTournament: TournamentRecord = {
        ...existing.tournament,
        "placement-player-ids": placements,
        "finalized-at": timestamp,
        "updated-at": timestamp,
        revision: existing.tournament.revision + 1,
      };
      const nextData = await recalculateWorkspaceInWorker(replaceTournamentBundle(data, {
        tournament: finalizedTournament,
        matches: existing.matches,
      }));
      setData(nextData);
    }, "大会を確定し、レートを更新しました。スコアと採用ベイは公開時に月単位で暗号化されます。");
  }

  async function handleSavePartsDraft(nextPartsData: PartsData) {
    assertCanManageGlobal();
    if (!hasPreview) {
      const saved = savePartsDraft(nextPartsData);
      setPartsData(saved);
      setPartsDirty(true);
      setStatus("パーツ変更を端末内へ保存しました。公開サイトへの反映は「公開」から実行してください。");
      return;
    }
    await runBusy(async () => {
      const updated = { ...nextPartsData, "updated-at": currentTimestamp() };
      await persistMasterDraft("parts-drafts", "master", { kind: "parts", parts: updated });
      setPartsData(savePartsDraft(updated, updated["updated-at"]));
      setPartsDirty(true);
    }, "パーツ情報をFirestoreへ一時保存しました。公開は行っていません。");
  }

  async function handleSaveNotice(input: NoticeDraftInput) {
    assertCanManageGlobal();
    const timestamp = currentTimestamp();
    const existing = data.notices.find(notice => notice["notice-id"] === input["notice-id"]);
    const notice: NoticeEntry = {
      "notice-id": existing?.["notice-id"] || input["notice-id"] || `notice-${crypto.randomUUID()}`,
      "published-on": input["published-on"], title: input.title, url: input.url,
      "created-at": existing?.["created-at"] || timestamp, "updated-at": timestamp,
    };
    const applyLocal = () => setData(current => ({
      ...current, notices: sortNotices([...current.notices.filter(item => item["notice-id"] !== notice["notice-id"]), notice]),
    }));
    if (hasPreview) {
      await runBusy(async () => {
        await persistMasterDraft("notice-drafts", notice["notice-id"], { kind: "notice", notice });
        applyLocal();
      }, "お知らせをFirestoreへ一時保存しました。公開は行っていません。");
    } else {
      applyLocal();
      setStatus("お知らせを端末内へ保存しました。公開から反映してください。");
    }
  }

  async function handleDeleteNotice(noticeId: string) {
    assertCanManageGlobal();
    const applyLocal = () => setData(current => ({
      ...current, notices: current.notices.filter(notice => notice["notice-id"] !== noticeId),
    }));
    if (hasPreview) {
      await runBusy(async () => {
        await persistMasterDraft("notice-drafts", noticeId, { kind: "notice", notice: null });
        applyLocal();
      }, "お知らせの削除予定をFirestoreへ一時保存しました。");
    } else {
      applyLocal();
      setStatus("お知らせを端末内から削除しました。公開から反映してください。");
    }
  }

  async function handleRestoreTerminalDataFromCloud() {
    assertCanManageGlobal();
    if (hasPreview && activeDraft) throw new Error("一時保存を確定または破棄してください。");
    const shouldRestore = window.confirm(
      hasPreview
        ? "端末内の大会・お知らせ・選手・パーツ下書きを、現在の確定済み静的データで置き換えます。端末だけにある未公開変更は失われます。続けますか？"
        : "端末内の大会・お知らせ・選手・パーツ下書きを、現在公開中の静的JSONとFirestoreの内容で置き換えます。端末だけにある未公開変更は失われます。続けますか？",
    );
    if (!shouldRestore) {
      return;
    }

    await runBusy(async () => {
      const keyDocument = await ensurePrivateDataKeyDocument();
      const confirmed = hasPreview ? await loadConfirmedWorkspace() : undefined;
      if (confirmed?.state === "empty") throw new Error("確定公開版がありません。");
      const published = confirmed?.data ?? await loadPublishedWorkspaceData(keyDocument);
      const replayHistory = await restorePreviewRatingHistory(published);
      const [committed, publishedParts] = await Promise.all([
        loadConfirmedPlayers(published["cloudflare-preview-revision"]),
        loadPublishedPartsData(),
      ]);
      await assertConfirmedRevision(published["cloudflare-preview-revision"] ?? 0);
      const restoredData: WorkspaceData = {
        players: committed,
        "rating-replay-history": replayHistory,
        tournaments: published.tournaments,
        notices: published.notices,
        "rating-state": published["rating-state"],
        "cloudflare-preview-revision": published["cloudflare-preview-revision"],
      };

      replacePartsDraftFromPublished(publishedParts);
      setCommittedPlayers(committed);
      setPublishedRatingState(published["rating-state"]);
      setPartsData(publishedParts);
      setPartsDirty(false);
      setPendingCredentials([]);
      setData(restoredData);
      setSelectedTournamentId(restoredData.tournaments.at(0)?.tournament["tournament-id"] ?? "");
    }, hasPreview ? "確定済み静的データから端末保存データを復元しました。" : "静的JSONとFirestoreから端末保存データを復元しました。");
  }

  async function handleGenerateStatistics(settings: StatisticsTopNSettings) {
    assertCanManageGlobal();
    if (!partsData) {
      setError("パーツマスターを読み込めていません。");
      return;
    }
    setIsBusy(true);
    setError("");
    setStatus("");
    try {
      // 統計算出中も画面操作を止めず、終了した結果だけを下書きへ保存します。
      const sourceKey = statisticsSourceKey(data.tournaments, partsData);
      const statistics = await generateStatisticsInWorker(
        data.tournaments,
        partsData,
        settings,
        currentTimestamp(),
      );
      const draft = { "source-key": sourceKey, data: statistics };
      saveStatisticsDraft(draft);
      setStatisticsDraft(draft);
      setStatus("公開用の統計データを生成しました。「公開」からHostingへ反映できます。");
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "統計データを生成できませんでした。");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRepublishTournamentStaticData(
    accessToken: string,
    onProgress: (message: string) => void,
  ) {
    assertCanManageGlobal();
    if (!partsData) {
      throw new Error("パーツマスターを読み込めていません。");
    }
    if (unsyncedPlayerIds.length) {
      throw new Error("選手変更をFirestoreへ反映してから大会データを再公開してください。");
    }

    setIsBusy(true);
    setError("");
    try {
      const publishData = data["rating-state"] ? data : await recalculateWorkspaceInWorker(data);
      const ratingState = publishData["rating-state"];
      if (!ratingState) {
        throw new Error("レート状態を生成できませんでした。");
      }

      onProgress("共通復号鍵を確認しています…");
      const keyDocument = await ensurePrivateDataKeyDocument();
      onProgress("大会一覧・月別大会JSONを再生成しています…");
      const generatedFiles = await buildStaticDataFiles(
        publishData.players,
        publishData.tournaments,
        partsData,
        ratingState,
        keyDocument,
      );

      onProgress("現在公開中の大会以外のJSONを保持しています…");
      const files = await prepareTournamentStaticRepublishFiles(generatedFiles);
      onProgress("大会データだけを差し替えて再公開しています…");
      await deployStaticDataToHosting(files, accessToken, onProgress);
    } finally {
      setIsBusy(false);
    }
  }

  async function handlePublishStaticData(
    accessToken: string,
    onProgress: (message: string) => void,
  ) {
    assertCanManageGlobal();
    if (!partsData) {
      throw new Error("パーツマスターを読み込めていません。");
    }
    if (unsyncedPlayerIds.length) {
      throw new Error("選手変更をFirestoreへ反映してから公開してください。");
    }
    if (!statisticsDraft) {
      throw new Error("「統計」で公開用統計データを生成してから公開してください。");
    }
    if (statisticsDraft["source-key"] !== currentStatisticsSourceKey) {
      throw new Error("大会・採用ベイ・結果・パーツが統計生成後に変更されています。統計を再生成してください。");
    }
    setIsBusy(true);
    setError("");
    try {
      const publishData = data["rating-state"] ? data : await recalculateWorkspaceInWorker(data);
      const ratingState = publishData["rating-state"];
      if (!ratingState) {
        throw new Error("レート状態を生成できませんでした。");
      }
      onProgress("共通復号鍵を確認しています…");
      const keyDocument = await ensurePrivateDataKeyDocument();
      onProgress("月別大会JSONを生成・暗号化しています…");
      const files = await buildStaticDataFiles(
        publishData.players,
        publishData.tournaments,
        partsData,
        ratingState,
        keyDocument,
      );
      files[STATIC_DATA_PATHS.notices] = JSON.stringify(buildNoticesData(publishData.notices));
      files[STATIC_DATA_PATHS.statistics] = JSON.stringify(statisticsDraft.data);
      onProgress("お知らせ・統計JSONを追加しています…");
      await deployStaticDataToHosting(files, accessToken, onProgress);
      markPartsDraftPublished();
      setPartsDirty(false);
      setPublishedRatingState(buildPublicRatingStateData(publishData.players, ratingState));
      setData(publishData);
    } finally {
      setIsBusy(false);
    }
  }


  /** 選手・パーツ・お知らせの固定下書きだけを確定し、配信失敗時も同じ申請を再利用します。 */
  async function handlePublishMasterDraft() {
    const baseUrl = import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL?.trim();
    const user = getWorkspaceFirebaseClients().auth.currentUser;
    if (!baseUrl || !user || user.uid !== access.uid) {
      setError("管理者ログイン・検証用APIを確認してください。");
      return;
    }
    setIsBusy(true);
    setError("");
    setStatus("");
    let publicationLock: DraftCleanupInput | undefined;
    let hasCommitStarted = false;
    let reservationToken: string | undefined;
    let reservationAuthToken: string | undefined;
    try {
      const active = await loadActiveWorkspaceDraft(access.uid);
      if (!active || active["draft-kind"] === "tournament-drafts") {
        throw new Error("公開するマスターを一時保存してください。");
      }
      const kind = active["draft-kind"];
      if (kind !== "player-drafts") assertCanManageGlobal();
      const id = active["target-id"];
      const draft = parseMasterDraft(active.document, id, kind);
      const revision = draft.document["base-revision"];
      const token = await user.getIdToken();
      let state = await loadStaticPublicationStatus(baseUrl, token);
      if (state.status === "activation-uncertain") state = await reconcileStaticPublication(baseUrl, token);
      const existing = resolveMasterPublicationRevision(active, state);
      // 手動再操作時に最新の公開基準を復元します。自動公開は行いません。
      const needsRebase = !active["is-publishing"] && state.status === "published" && state.revision > revision;
      if (needsRebase) {
        if (activeDraft?.document["draft-token"] !== draft.document["draft-token"]) throw new Error("別端末で一時保存が変更されています。再読み込みしてください。");
        await refreshData();
        return;
      }
      let nextRevision: number;
      let isPublished = false;
      let fixed = active;

      // 応答を失っても、確定済み候補または配信済み記録を優先します。
      if (existing && active["is-publishing"] && active["commit-started"]) {
        nextRevision = existing.revision;
        isPublished = existing.isPublished;
      } else {
        // 先行公開中なら、Firestoreの選手原本や固定下書きに触れずに停止します。
        reservationAuthToken = token;
        const isRecovering = !!active["is-publishing"] && !!active["commit-started"];
        const expectedRevision = isRecovering ? state.revision : revision;
        if (expectedRevision < revision) throw new Error("公開基準が不正です。");
        if (state.status !== "published") throw new Error("公開状態を確認してください。");
        const previousParts = kind === "parts-drafts" ? await loadPublishedPartsData() : undefined;
        // 確定開始後は下書き・選手原本のトークンを変更しません。別の公開が先行した場合も対象を照合します。
        if (isRecovering && expectedRevision > revision && kind !== "player-drafts") {
          const published = await loadConfirmedWorkspace();
          if (published.state !== "ready" || published.data["cloudflare-preview-revision"] !== expectedRevision) {
            throw new Error("最新の公開基準を確認できません。");
          }
          const parts = previousParts ?? await loadPublishedPartsData();
          const targetKey = await draftTargetKey({ kind, id, base: { revision: expectedRevision, data: published.data, parts } });
          if (targetKey !== draft.document["base-target-key"]) throw new Error("同じ編集対象が変更されています。一時保存は保持しています。");
        }
        // ロック取得前に独立公開の対象外の変更を拒否します。
        const input = buildMasterPublicationRequest(draft, previousParts);
        if (active["is-publishing"]) {
          if (!active["commit-started"] || active["proposal-id"] !== draft.document["draft-token"]) {
            throw new Error("別端末で公開準備中です。再読み込みしてください。");
          }
        } else {
          // 画面に読み込んだ下書きとサーバーの下書きが一致する場合だけ固定します。
          if (activeDraft?.document["draft-token"] !== draft.document["draft-token"]) {
            throw new Error("別端末で一時保存が更新されています。再読み込みしてください。");
          }
          const saved = await saveMasterDraft({
            uid: access.uid, collection: kind, id, value: draft.value, baseRevision: revision,
            baseTargetKey: draft.document["base-target-key"],
            expectedToken: draft.document["draft-token"], isPublishing: true,
          });
          publicationLock = { uid: access.uid, collection: kind, id, expected: saved };
          fixed = { "draft-kind": kind, "target-id": id, document: saved,
            "is-publishing": true, "commit-started": false };
          setActiveDraft(fixed);
          setMasterDraftTokens({ [`${kind}:${id}`]: saved["draft-token"] });
          // 固定トークンで予約し、Firestoreの確定より先に排他制御を取得します。
          reservationToken = saved["draft-token"];
          await reserveStaticDraft(baseUrl, token, expectedRevision, reservationToken);
          // マスター公開には別の申請IDがないため、固定下書きトークンを申請IDとして使用します。
          if (kind === "player-drafts") {
            // Firestoreの選手原本と確定開始フラグを一括確定します。
            await commitPlayerMasterDraft({ access, draft: fixed });
          } else {
            const canCommit = await transitionPublicationLock(publicationLock, "commit", saved["draft-token"]);
            if (!canCommit) throw new Error("公開準備が取り消されました。再読み込みしてください。");
          }
          hasCommitStarted = true;
          fixed = { ...fixed, "commit-started": true, "proposal-id": saved["draft-token"] };
          setActiveDraft(fixed);
          input["draft-token"] = saved["draft-token"];
        }
        // 再試行時も同じ固定トークンで予約し、Firestore原本と照合します。
        if (isRecovering) {
          reservationToken = fixed.document["draft-token"];
          await reserveStaticDraft(baseUrl, token, expectedRevision, reservationToken);
          if (kind === "player-drafts") await commitPlayerMasterDraft({ access, draft: fixed });
        }
        setStatus("一時保存したマスターをStatic Assetsへ確定しています…");
        input["expected-revision"] = expectedRevision;
        const result = await publishStaticMaster(baseUrl, token, input);
        nextRevision = result.revision;
        isPublished = result.status === "published" && result["published-revision"] === nextRevision;
      }

      if (!isPublished) throw new Error("配信完了を確認できません。公開情報を更新から再試行してください。");
      // 配信成功後も固定した下書きと一致する場合だけ削除します。
      const cleanup = await deleteMatchingWorkspaceDraft({
        uid: access.uid, collection: kind, id, expected: fixed.document, allowPublishing: true,
      });
      await refreshData();
      setStatus(cleanup === "changed"
        ? `公開リビジョン ${nextRevision} の配信が完了しました。別端末の下書きを保持しました。`
        : `公開リビジョン ${nextRevision} の配信が完了しました。`);
    } catch (caughtError) {
      // 確定開始前だけ解除し、通信結果が不明な確定済み下書きは保持します。
      if (publicationLock && !hasCommitStarted) {
        try {
          await transitionPublicationLock(publicationLock, "release");
          setActiveDraft(await loadActiveWorkspaceDraft(access.uid));
        } catch {
          setStatus("一時保存を保持しています。再読み込みしてください。");
        }
      }
      setError(caughtError instanceof Error ? caughtError.message : "マスター公開に失敗しました。");
    } finally {
      if (reservationToken && reservationAuthToken) {
        try { await releaseStaticReservation(baseUrl, reservationAuthToken, reservationToken); }
        catch { /* 通信異常時は予約の有効期限で解除されます。 */ }
      }
      setIsBusy(false);
    }
  }

  /**
   * Cloudflare版の固定下書きを計算・公開します。
   * 既存Firebase Hostingへの書き込みは行いません。
   */
  async function handleSaveCloudflarePreview(onProgress: (message: string) => void, shouldDeploy = false) {
    if (!shouldDeploy) {
      await handleSaveTournamentDraft();
      return;
    }
    const baseUrl = import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL?.trim();
    const user = getWorkspaceFirebaseClients().auth.currentUser;
    const bundle = data.tournaments.find(item => item.tournament["tournament-id"] === selectedTournamentId);
    const revision = data["cloudflare-preview-revision"];
    if (!baseUrl || !user || user.uid !== access.uid || !bundle || !revision) {
      throw new Error("管理者ログイン・対象大会・公開基準を確認してください。");
    }
    assertCanEditTournament(bundle.tournament);
    if (!bundle.tournament["finalized-at"]) throw new Error("大会結果を確定してください。");

    setIsBusy(true);
    setError("");
    setStatus("");
    let publicationLock: DraftCleanupInput | undefined;
    let hasCommitStarted = false;
    let reservationToken: string | undefined;
    let reservationAuthToken: string | undefined;
    try {
      // 確定開始済みの大会は固定申請だけで復旧します。
      const locked = await loadActiveWorkspaceDraft(access.uid);
      if (locked?.["is-publishing"] && locked["commit-started"]) {
        if (locked["draft-kind"] !== "tournament-drafts" || locked["target-id"] !== selectedTournamentId) {
          throw new Error("復旧対象の公開申請を確認できません。");
        }
        await handleRecoverTournamentPublication(onProgress);
        return;
      }
      // 後からの手動操作では最新基準を確認し、画面の未保存入力も先に保持します。
      const token = await user.getIdToken();
      const latest = await loadStaticPublicationStatus(baseUrl, token);
      if (latest.status === "published" && latest.revision > revision) {
        const saved = await saveTournamentDraft({ uid: access.uid, bundle, baseRevision: revision,
          baseTargetKey: await currentDraftTargetKey("tournament-drafts", selectedTournamentId, revision),
          expectedToken: draftTokens[selectedTournamentId] });
        setActiveDraft({ "draft-kind": "tournament-drafts", "target-id": selectedTournamentId, document: saved });
        await refreshData();
        return;
      }
      // 公開済み基準から大会revisionを取得します。端末内の編集回数は基準にしません。
      if (latest.status !== "published" || latest["publication-reserved"]) throw new Error("別の公開処理が進行中です。");
      const published = await loadConfirmedWorkspace();
      if (published.state !== "ready" || published.data["cloudflare-preview-revision"] !== revision) {
        throw new Error("公開基準が変わりました。最新公開情報との照合が必要です。");
      }
      const original = published.data.tournaments.find(item => item.tournament["tournament-id"] === selectedTournamentId);
      // 公開前に最新入力を固定下書きへ保存し、競合時は確定を開始しません。
      const saved = await saveTournamentDraft({
        uid: access.uid, bundle, baseRevision: revision,
        baseTargetKey: await currentDraftTargetKey("tournament-drafts", selectedTournamentId, revision),
        expectedToken: draftTokens[selectedTournamentId], isPublishing: true,
      });
      publicationLock = { uid: access.uid, collection: "tournament-drafts", id: selectedTournamentId, expected: saved };
      setDraftTokens({ [selectedTournamentId]: saved["draft-token"] });
      setActiveDraft({ "draft-kind": "tournament-drafts", "target-id": selectedTournamentId, document: saved,
        "is-publishing": true, "commit-started": false });
      reservationToken = saved["draft-token"];
      reservationAuthToken = token;
      const proposalId = reservationToken;
      const fixed = parseTournamentDraft(saved, selectedTournamentId).bundle;
      const proposal = staticTournamentProposal(fixed, revision, original?.tournament.revision ?? 0, proposalId);
      onProgress("確定済み原本からレートと統計を計算しています…");
      const input = await loadStaticTournamentCalculation(baseUrl, token, proposal);
      const calculated = await calculateScopedTournament(input, await ensurePrivateDataKeyDocument());
      // Firestore上で確定開始を記録してからStatic Assetsへ送信します。解除済みなら送信しません。
      const canCommit = await transitionPublicationLock(publicationLock, "commit", proposalId);
      if (!canCommit) throw new Error("公開準備が取り消されました。再読み込みしてください。");
      hasCommitStarted = true;
      setActiveDraft({ "draft-kind": "tournament-drafts", "target-id": selectedTournamentId, document: saved,
        "is-publishing": true, "commit-started": true, "proposal-id": proposalId });
      const result = await commitStaticTournament(baseUrl, token, { proposal, commit: calculated });
      // 配信成功後だけ、公開した内容と一致する一時保存を削除します。
      let message = `公開リビジョン ${result.revision} の配信が完了しました。`;
      try {
        const cleanup = await deleteMatchingWorkspaceDraft({
          uid: access.uid, collection: "tournament-drafts", id: selectedTournamentId, expected: saved, allowPublishing: true,
        });
        if (cleanup === "changed") {
          message += " 別端末の下書きを保持しました。";
        } else {
          await refreshData();
        }
      } catch {
        message += " 一時保存の削除に失敗しました。下書きを保持しています。";
      }
      setStatus(message);
      onProgress(message);
    } catch (caughtError) {
      // 確定前だけ解除を試みます。通信結果不明でもトランザクションが確定開始済みを拒否します。
      if (publicationLock && !hasCommitStarted) {
        try {
          await transitionPublicationLock(publicationLock, "release");
          setActiveDraft(await loadActiveWorkspaceDraft(access.uid));
        } catch {
          setStatus("一時保存を保持しています。再読み込みして公開状態を確認してください。");
        }
      }
      setError(caughtError instanceof Error ? caughtError.message : "大会の確定に失敗しました。");
      throw caughtError;
    } finally {
      if (reservationToken && reservationAuthToken) {
        try { await releaseStaticReservation(baseUrl, reservationAuthToken, reservationToken); }
        catch { /* 通信異常時は予約の有効期限で解除されます。 */ }
      }
      setIsBusy(false);
    }
  }

  /** 読込失敗画面からも、固定された大会申請だけを使って公開を再試行します。 */
  async function handleRecoverTournamentPublication(onProgress: (message: string) => void = setStatus): Promise<void> {
    const baseUrl = import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL?.trim();
    const user = getWorkspaceFirebaseClients().auth.currentUser;
    if (!baseUrl || !user || user.uid !== access.uid) {
      setError("管理者ログイン・検証用APIを確認してください。");
      return;
    }
    setIsBusy(true);
    setError("");
    let reservationToken: string | undefined;
    let authToken: string | undefined;
    try {
      const locked = await loadActiveWorkspaceDraft(access.uid);
      const proposalId = locked?.["proposal-id"];
      const isRecoverable = locked?.["draft-kind"] === "tournament-drafts" && !!locked["is-publishing"]
        && !!locked["commit-started"] && !!proposalId;
      if (!isRecoverable || !locked || !proposalId) throw new Error("復旧対象の公開申請を確認できません。");
      authToken = await user.getIdToken();
      let state = await loadStaticPublicationStatus(baseUrl, authToken);
      if (state.status === "activation-uncertain") state = await reconcileStaticPublication(baseUrl, authToken);
      const existing = resolveMasterPublicationRevision(locked, state);
      if (existing?.isPublished) {
        await refreshData();
        return;
      }
      // 配信前に失敗した場合は固定下書きを使用して最新の確定版から再計算します。
      if (state.status !== "published" || state.revision < locked.document["base-revision"]) throw new Error("公開基準が不正です。");
      const published = await loadConfirmedWorkspace();
      if (published.state !== "ready" || published.data["cloudflare-preview-revision"] !== state.revision) throw new Error("公開基準が一致しません。");
      const id = locked["target-id"];
      const parts = await loadPublishedPartsData();
      const targetKey = await draftTargetKey({ kind: "tournament-drafts", id, base: { revision: state.revision,
        data: published.data, parts } });
      if (targetKey !== locked.document["base-target-key"]) throw new Error("同じ大会が変更されています。下書きを保持しています。");
      if (proposalId !== locked.document["draft-token"]) throw new Error("旧形式の確定申請です。移行前に復旧してください。");
      const bundle = parseTournamentDraft(locked.document, id).bundle;
      const original = published.data.tournaments.find(item => item.tournament["tournament-id"] === id);
      reservationToken = proposalId;
      const proposal = staticTournamentProposal(bundle, state.revision, original?.tournament.revision ?? 0, proposalId);
      onProgress("保存済み申請から最新基準でレート・統計を再計算しています…");
      const input = await loadStaticTournamentCalculation(baseUrl, authToken, proposal);
      const calculated = await calculateScopedTournament(input, await ensurePrivateDataKeyDocument());
      const result = await commitStaticTournament(baseUrl, authToken, { proposal, commit: calculated });
      await deleteMatchingWorkspaceDraft({ uid: access.uid, collection: "tournament-drafts", id, expected: locked.document, allowPublishing: true });
      await refreshData();
      onProgress("公開リビジョン " + result.revision + " の配信が完了しました。");
    } catch (error) {
      setError(error instanceof Error ? error.message : "大会の公開復旧に失敗しました。");
    } finally {
      if (reservationToken && authToken) {
        try { await releaseStaticReservation(baseUrl, authToken, reservationToken); }
        catch { /* 通信異常時は予約の有効期限で解除されます。 */ }
      }
      setIsBusy(false);
    }
  }

  /** 公開状態の読込だけでは端末下書きの基準番号を変更しません。 */
  const handleLoadCloudflarePreviewStatus = useCallback(async () => {
    const baseUrl = import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL?.trim();
    const user = getWorkspaceFirebaseClients().auth.currentUser;
    if (!baseUrl || !user || user.uid !== access.uid) {
      throw new Error("検証用APIの設定または管理者権限を確認してください。");
    }
    return loadStaticPublicationStatus(baseUrl, await user.getIdToken());
  }, [access.uid, access.role]);

  /** 再試行は既存の公開候補だけに対して行い、端末変更を混ぜません。 */
  async function handleRetryCloudflarePreview(revision: number, onProgress: (message: string) => void) {
    const baseUrl = import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL?.trim();
    const user = getWorkspaceFirebaseClients().auth.currentUser;
    if (!baseUrl || !user || user.uid !== access.uid) {
      throw new Error("検証用APIの設定または管理者ログインを確認してください。");
    }
    setIsBusy(true);
    setError("");
    try {
      onProgress("実際の配信状態を照合しています…");
      const token = await user.getIdToken();
      const before = await loadStaticPublicationStatus(baseUrl, token);
      const state = before.status === "activation-uncertain" ? await reconcileStaticPublication(baseUrl, token) : before;
      if (state.status !== "published" || state.revision <= revision) throw new Error("配信完了を確認できません。");
      await refreshData();
      setStatus("公開リビジョン " + state.revision + " の配信が完了しました。");
      onProgress("公開リビジョン " + state.revision + " の配信が完了しました。");
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "公開の再試行に失敗しました。");
      throw caughtError;
    } finally {
      setIsBusy(false);
    }
  }

  /** 破棄は取得時の内容に限定し、別端末の変更を消さないようにします。 */
  async function handleDiscardActiveDraft() {
    if (!hasPreview || !activeDraft) return;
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
      && (!hasPreview || !activeDraft || (activeDraft["draft-kind"] === "player-drafts" && activeDraft["target-id"] === player["management-id"])),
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
    handleLoadCloudflarePreviewStatus,
    handleRetryCloudflarePreview,
    openTournament,
    openResults,
  };
}
