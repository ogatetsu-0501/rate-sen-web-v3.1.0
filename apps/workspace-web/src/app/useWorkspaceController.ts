import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { currentTimestamp } from "@shared/date";
import { canEditPlayer, canEditTournament, canManageGlobalData } from "@shared/access";
import type {
  MatchRecord,
  PartsData,
  PendingLoginCredential,
  PlayerRecord,
  RatingStateDocument,
  StatisticsTopNSettings,
  TournamentRecord,
  WorkspaceAccess,
} from "@shared/types";
import { buildPublicRatingStateData } from "@core/static-data";
import { applyWorkspaceNoticeDraft, buildWorkspaceNotice, removeWorkspaceNotice } from "@workspace/features/notices/noticeDraftChanges";
import type { NoticeDraftInput } from "@workspace/features/notices/types";
import type { TournamentManagersUpdateInput, TournamentUpdateInput } from "@workspace/features/tournaments/types";
import {
  applyPlayersToFirebase,
  ensurePrivateDataKeyDocument,
  loadCommittedPlayers,
} from "@workspace/lib/firebase";
import { readWorkspaceConnection } from "@workspace/lib/workspaceConnection";
import { loadWorkspaceRefreshSnapshot } from "./loadWorkspaceRefreshSnapshot";
import { createWorkspaceRefreshGate } from "./workspaceRefreshGate";
import { loadTerminalRestoreSnapshot } from "./loadTerminalRestoreSnapshot";
import { createWorkspacePublicationReads } from "./workspacePublicationReads";
import { collectWorkspaceUsage } from "./workspaceUsage";
import { rebaseWorkspaceDraft } from "@workspace/features/workspace-drafts/rebaseWorkspaceDraft";
import { useWorkspaceDraftAutosave } from "@workspace/features/workspace-drafts/useWorkspaceDraftAutosave";
import { summarizeMasterDraft, summarizeTournamentDraft } from "@workspace/features/workspace-drafts/draftListPresentation";
import { restoreSelectedMasterDraft } from "@workspace/features/workspace-drafts/restoreSelectedMasterDraft";
import { applyWorkspaceDraftOnLoad } from "@workspace/features/workspace-drafts/applyWorkspaceDraftOnLoad";
import { recoverWorkspaceDraftOnLoad } from "@workspace/features/workspace-drafts/recoverWorkspaceDraftOnLoad";
import { assertTournamentManagerSelection, buildOwnedTournamentDraft, buildTournamentBeyEdit, buildTournamentManagersEdit } from "@workspace/features/tournaments/workspaceTournamentChanges";
import { applyWorkspaceMatchResult, finalizeWorkspacePreliminary, finalizeWorkspaceTournament } from "@workspace/features/matches/workspaceMatchChanges";
import { useWorkspaceRatingFallback } from "@workspace/features/rating/useWorkspaceRatingFallback";
import { loadStaticPublicationStatus } from "@workspace/features/publish/staticPublicationClient";
import { readWorkspacePublicationSession } from "@workspace/features/publish/workspacePublicationSession";
import { publishWorkspaceTournament } from "@workspace/features/publish/publishWorkspaceTournament";
import { recoverTournamentPublication } from "@workspace/features/publish/recoverTournamentPublication";

import { listAdminUsers } from "@workspace/lib/firebase/adminUsers";

import {
  isPartsDraftDirty,
  loadPartsDraft,
  loadPublishedPartsData,
  markPartsDraftPublished,
  replacePartsDraftFromPublished,
  savePartsDraft,
} from "@workspace/features/parts/partsStore";
import {
  loadPublishedRatingState,
  loadPublishedWorkspaceData,
} from "@workspace/lib/publishedWorkspace";
import {
  recalculateWorkspaceInWorker,
} from "@workspace/lib/workspaceWorkerClient";
import { generateWorkspaceStatisticsDraft } from "@workspace/features/statistics/generateWorkspaceStatisticsDraft";
import {
  loadStatisticsDraft,
  saveStatisticsDraft,
  statisticsSourceKey,
} from "@workspace/features/statistics/statisticsStore";
import { loadWorkspaceDraft } from "@workspace/lib/workspaceStore";
import { loadTournamentDrafts, saveTournamentDraft } from "@workspace/features/tournament-drafts/firestoreDrafts";
import { restoreSelectedTournamentDraft } from "@workspace/features/tournament-drafts/restoreSelectedTournamentDraft";
import { publishWorkspaceMaster } from "@workspace/features/publish/publishWorkspaceMaster";
import type { TournamentDraftSummary } from "@workspace/features/tournament-drafts/types";
import { loadActiveWorkspaceDraft, deleteMatchingWorkspaceDraft, loadMasterDrafts, saveMasterDraft } from "@workspace/features/workspace-drafts/firestoreDrafts";
import { draftTargetKey, draftPlayerRecord, masterDraftCollectionFor, playerDraftBaseKey } from "@workspace/features/workspace-drafts/draftModel";
import type { ActiveWorkspaceDraft, MasterDraftCollection, MasterDraftValue, PublishedDraftBase, DraftCollection } from "@workspace/features/workspace-drafts/types";
import type {
  TournamentBundle,
  WorkspaceData,
  WorkspacePageKey,
  WorkspaceLoadState,
} from "@workspace/types/workspaceType";

import {
  EMPTY_DATA,
  replaceTournamentBundle,
} from "./workspaceModel";
import { buildEditedTournamentBundle, tournamentStructureChanged } from "@workspace/features/tournaments/tournamentEditApplication";
import { applyPlayerDraftEdit, assertCanApplyPlayerChanges, prepareOwnedPlayerDraft, preparePlayerDraftDeletion } from "@workspace/features/players/playerDraftChanges";
import { dirtyPlayerIds } from "@workspace/features/players/playerWorkspaceSync";

/** 管理画面の編集・一時保存・公開を接続モードに応じて制御します。 */
export function useWorkspaceController(access: WorkspaceAccess) {
  const { mode, apiBaseUrl } = readWorkspaceConnection();
  const isStaticWorkspace = mode !== "legacy-hosting";
  const [data, setData] = useState<WorkspaceData>(EMPTY_DATA);
  const [committedPlayers, setCommittedPlayers] = useState<PlayerRecord[]>([]);
  const [publishedRatingState, setPublishedRatingState] = useState<RatingStateDocument | null>(null);
  const [pendingCredentials, setPendingCredentials] = useState<PendingLoginCredential[]>([]);
  const [partsData, setPartsData] = useState<PartsData | null>(null);
  const [partsDirty, setPartsDirty] = useState(false);
  const [statisticsDraft, setStatisticsDraft] = useState(loadStatisticsDraft);
  const [currentPage, setCurrentPage] = useState<WorkspacePageKey>(
    isStaticWorkspace ? "export" : "players",
  );
  const [selectedTournamentId, setSelectedTournamentId] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [refreshGate] = useState(createWorkspaceRefreshGate);
  const [loadState, setLoadState] = useState<WorkspaceLoadState>("loading");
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

  const { restorePreviewRatingHistory, loadConfirmedWorkspace, loadConfirmedPlayers, assertConfirmedRevision } =
    createWorkspacePublicationReads({
      access, apiBaseUrl, isStaticWorkspace, loadPublicationStatus: () => handleLoadCloudflarePreviewStatus(),
    });

  /** 編集したデータでなく、読み込んだ公開済み原本から比較値を取得します。 */
  async function currentDraftTargetKey(kind: DraftCollection, id: string, revision: number): Promise<string | undefined> {
    if (kind === "player-drafts") return undefined;
    const base = publishedDraftBase.current;
    if (!base || base.revision !== revision) throw new Error("一時保存の基準を読み直してください。");
    return draftTargetKey({ kind, id, base });
  }

  async function refreshData() {
    const isCurrentRefresh = refreshGate.begin();
    setError("");
    setStatus("");
    setLoadState("loading");
    setIsLoading(true);
    try {
      // IndexedDB下書きの有無を先に確認し、初回起動と復元を区別します。
      const [legacyPlayers, localDraft, initialServerDraft] = await Promise.all([
        isStaticWorkspace ? Promise.resolve([]) : loadCommittedPlayers(),
        loadWorkspaceDraft(access.uid, canManageGlobalData(access)),
        isStaticWorkspace ? loadActiveWorkspaceDraft(access.uid) : Promise.resolve(undefined),
      ]);

      if (!isCurrentRefresh()) return;
      let serverDraft = await recoverWorkspaceDraftOnLoad({
        isStaticWorkspace, initialServerDraft, uid: access.uid,
        loadPublicationStatus: handleLoadCloudflarePreviewStatus,
        onActiveDraft: draft => { if (isCurrentRefresh()) setActiveDraft(draft); },
      });

      if (!isCurrentRefresh()) return;
      const snapshot = await loadWorkspaceRefreshSnapshot({
        isStaticWorkspace, legacyPlayers, localDraft,
      }, {
        loadConfirmedWorkspace, restorePreviewRatingHistory, loadConfirmedPlayers, recalculateWorkspaceInWorker,
        loadLegacyPublishedRatingState: loadPublishedRatingState,
      });
      if (!isCurrentRefresh()) return;
      const { committed, currentPublishedRatingState, resolvedLoadState, allowInitialParts } = snapshot;
      let loadedData = snapshot.loadedData;

      // パーツも正常に読み込めてから管理画面と自動保存を解放します。
      let loadedParts = isStaticWorkspace && !allowInitialParts ? await loadPublishedPartsData() : await loadPartsDraft(allowInitialParts);
      if (!isCurrentRefresh()) return;
      // 公開済み原本は下書き適用前に保持し、再保存しても比較元を上書きしません。
      const revision = loadedData["cloudflare-preview-revision"] ?? 0;
      await assertConfirmedRevision(revision);
      if (!isCurrentRefresh()) return;
      const nextBase: PublishedDraftBase = { revision, data: loadedData, parts: loadedParts };
      const didRebase = isStaticWorkspace && !!serverDraft && serverDraft.document["base-revision"] !== revision;
      if (didRebase && serverDraft) {
        serverDraft = await rebaseWorkspaceDraft({
          access, draft: serverDraft, nextBase, committed,
          loadPublicationStatus: handleLoadCloudflarePreviewStatus, assertCanManageGlobal,
        });
      }
      if (!isCurrentRefresh()) return;
      // Cloudflare版では端末の古い大会編集よりFirestoreの一時保存を優先します。
      setActiveDraft(serverDraft);
      setDraftTokens({});
      setMasterDraftTokens({});
      if (serverDraft) {
        const restored = await applyWorkspaceDraftOnLoad({
          access, serverDraft, committed, loadedData, loadedParts,
          replaceTournamentBundle, recalculateWorkspaceInWorker,
        });
        if (!isCurrentRefresh()) return;
        loadedData = restored.data;
        loadedParts = restored.parts;
        const navigation = restored.navigation;
        if (navigation) {
          if (navigation.page === "matches") {
            setDraftTokens({ [navigation.id]: navigation.token });
            setSelectedTournamentId(navigation.id);
          } else {
            setMasterDraftTokens({ [navigation.key]: navigation.token });
          }
          setCurrentPage(navigation.page);
        }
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
      setLoadState(resolvedLoadState);
      if (didRebase) setStatus("編集対象が変更されていないため、一時保存を最新の公開基準へ更新しました。「公開情報を更新」から再実行できます。");
    } catch (caughtError) {
      if (!isCurrentRefresh()) return;
      // 以前のデータや空の初期値を勝手に上書きせず、画面操作を停止します。
      setLoadState("failed");
      setError(caughtError instanceof Error ? caughtError.message : "データを取得できませんでした。");
    } finally {
      if (isCurrentRefresh()) setIsLoading(false);
    }
  }

  useEffect(() => {
    void refreshData();
    return refreshGate.invalidate;
  }, [refreshGate]);

  useWorkspaceDraftAutosave({ accountUid: access.uid, data, isLoading, loadState, setError });

  const currentRatingStates = useWorkspaceRatingFallback(data, loadState, setError);

  const { usedPartIds, protectedPlayerIds } = useMemo(
    () => collectWorkspaceUsage(data.tournaments),
    [data.tournaments],
  );

  const unsyncedPlayerIds = useMemo(() => {
    return dirtyPlayerIds(data.players, committedPlayers);
  }, [data.players, committedPlayers]);

  const currentStatisticsSourceKey = useMemo(() => {
    return partsData ? statisticsSourceKey(data.tournaments, partsData) : "";
  }, [data.tournaments, partsData]);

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

  /** Cloudflare版の本人専用下書きへ保存し、確定マスターは変更しません。 */
  async function persistMasterDraft(id: string, value: MasterDraftValue, isCurrent?: () => boolean) {
    const kind = masterDraftCollectionFor(value);
    if (!isStaticWorkspace) throw new Error("Cloudflare版専用の一時保存です。");
    if (kind !== "player-drafts") assertCanManageGlobal();
    if (activeDraft && (activeDraft["draft-kind"] !== kind || activeDraft["target-id"] !== id)) throw new Error("別の一時保存を確定または破棄してください。");
    const key = `${kind}:${id}`;
    const baseRevision = data["cloudflare-preview-revision"] ?? 0;
    const baseTargetKey = await currentDraftTargetKey(kind, id, baseRevision);
    if (isCurrent?.() === false) return "";
    const saved = await saveMasterDraft({
      uid: access.uid, id, value, baseRevision, baseTargetKey, expectedToken: masterDraftTokens[key],
    });
    if (isCurrent?.() === false) return "";
    setMasterDraftTokens(current => ({ ...current, [key]: saved["draft-token"] }));
    setActiveDraft({ "draft-kind": kind, "target-id": id, document: saved });
    // 同じ操作で公開する場合は、Reactの再描画を待たず保存済みトークンを照合します。
    return saved["draft-token"];
  }

  /** 一覧にはパスワードや原本を渡さず、復元先を明示的に選択します。 */
  async function handleLoadMasterDrafts(kind: MasterDraftCollection): Promise<TournamentDraftSummary[]> {
    if (!isStaticWorkspace) throw new Error("Cloudflare版専用の一時保存です。");
    if (kind !== "player-drafts") assertCanManageGlobal();
    return (await loadMasterDrafts(access.uid, kind)).map(summarizeMasterDraft);
  }

  /** 選んだ1件だけを復元します。基準版や権限が変わっていれば上書きしません。 */
  async function handleRestoreMasterDraft(kind: MasterDraftCollection, summary: TournamentDraftSummary) {
    if (!isStaticWorkspace) throw new Error("Cloudflare版専用の一時保存です。");
    if (kind !== "player-drafts") assertCanManageGlobal();
    await runBusy(async () => {
      const restored = await restoreSelectedMasterDraft({
        access, kind, summary, data, committedPlayers, protectedPlayerIds, usedPartIds,
        loadConfirmedPlayers, assertConfirmedRevision,
      });
      if (restored.kind === "player") {
        setData(restored.data);
        // 復元した選手には以前のセッションのパスワードを引き継ぎません。
        setPendingCredentials(current => current.filter(credential => credential["player-id"] !== summary.id));
      } else if (restored.kind === "parts") {
        setPartsData(savePartsDraft(restored.parts, restored.parts["updated-at"]));
        setPartsDirty(true);
      } else {
        setData(current => {
          return { ...current, notices: applyWorkspaceNoticeDraft(current.notices, summary.id, restored.notice) };
        });
      }
      setMasterDraftTokens(current => ({ ...current, [`${kind}:${summary.id}`]: summary.token }));
    }, "Firestoreの一時保存を復元しました。");
  }

  async function handleSavePlayerDraft(
    player: PlayerRecord,
    credential: PendingLoginCredential | null,
    shouldPublish = false,
  ): Promise<void> {
    const { existing, ownedPlayer } = prepareOwnedPlayerDraft(access, data.players, player);
    const isCurrentSave = refreshGate.capture();
    let savedToken = "";
    await runBusy(async () => {
      const players = applyPlayerDraftEdit(data.players, ownedPlayer, !!existing);

      // 先にWorkerで計算し、成功した下書きだけを端末へ反映します。
      const updatedData = await recalculateWorkspaceInWorker({ ...data, players });
      // 再読込後や画面終了後に、旧版を基準とした選手下書きを送信しません。
      if (!isCurrentSave()) return;
      if (isStaticWorkspace) {
        const committed = committedPlayers.find(item => item["management-id"] === player["management-id"]);
        savedToken = await persistMasterDraft(player["management-id"], {
          kind: "player", "base-player-key": playerDraftBaseKey(committed), player: draftPlayerRecord(ownedPlayer),
        }, isCurrentSave);
      }
      if (!isCurrentSave()) return;
      setData(updatedData);
      setPendingCredentials((current) => {
        const withoutPlayer = current.filter((item) => item["player-id"] !== player["management-id"]);
        return credential ? [...withoutPlayer, credential] : withoutPlayer;
      });
    }, isStaticWorkspace ? "選手情報をFirestoreへ一時保存しました。確定マスターは未更新です。" : "選手変更を端末内へ保存しました。Firestoreにはまだ反映していません。", isCurrentSave);
    if (isCurrentSave() && shouldPublish && !!savedToken) await handlePublishMasterDraft(savedToken);
  }

  async function handleDeletePlayerDraft(playerId: string): Promise<void> {
    const deletion = preparePlayerDraftDeletion({
      access, playerId, players: data.players, committedPlayers, protectedPlayerIds,
    });
    if (!deletion) return;
    if ("error" in deletion) {
      setError(deletion.error);
      return;
    }
    const isCurrentDelete = refreshGate.capture();
    await runBusy(async () => {
      const updatedData = await recalculateWorkspaceInWorker({
        ...data,
        players: data.players.filter((player) => player["management-id"] !== playerId),
      });
      if (!isCurrentDelete()) return;
      if (isStaticWorkspace) {
        const committed = committedPlayers.find(item => item["management-id"] === playerId);
        await persistMasterDraft(playerId, {
          kind: "player", "base-player-key": playerDraftBaseKey(committed), player: null,
        }, isCurrentDelete);
      }
      if (!isCurrentDelete()) return;
      setData(updatedData);
      setPendingCredentials((current) => {
        return current.filter((credential) => credential["player-id"] !== playerId);
      });
    }, isStaticWorkspace ? "選手の削除予定をFirestoreへ一時保存しました。" : deletion.message, isCurrentDelete);
  }

  async function handleApplyPlayers(): Promise<void> {
    if (isStaticWorkspace) {
      setError("Cloudflare版の個別確定処理は準備中です。");
      return;
    }
    if (!unsyncedPlayerIds.length) {
      setStatus("Firestoreへ反映する選手変更はありません。");
      return;
    }
    assertCanApplyPlayerChanges(access, data.players, committedPlayers, unsyncedPlayerIds);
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
    return (await loadTournamentDrafts(access.uid)).map(summarizeTournamentDraft);
  }

  /** 選択した1大会だけを復元し、他の端末入力は変更しません。 */
  async function handleRestoreTournamentDraft(summary: TournamentDraftSummary) {
    await runBusy(async () => {
      const restored = await restoreSelectedTournamentDraft({
        uid: access.uid, summary, data, assertCanEditTournament, replaceTournamentBundle,
      });
      setData(restored);
      setDraftTokens(current => ({ ...current, [summary.id]: summary.token }));
      setSelectedTournamentId(summary.id);
    }, "Firestoreに一時保存した大会情報を復元しました。");
  }

  async function handleCreateTournament(bundle: TournamentBundle) {
    if (isStaticWorkspace && activeDraft) throw new Error("一時保存を確定または破棄してください。");
    await runBusy(async () => {
      const createdBundle = buildOwnedTournamentDraft(bundle, access.uid);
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
    assertTournamentManagerSelection(input);

    await runBusy(async () => {
      const users = await listAdminUsers();
      const enabledUids = new Set(users.filter((user) => user.enabled).map((user) => user.uid));
      const changed = buildTournamentManagersEdit(existing, input, enabledUids, currentTimestamp);
      setData((currentData) => replaceTournamentBundle(currentData, changed));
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

    const structureChanged = tournamentStructureChanged(targetBundle.tournament, input);
    const dateChanged = targetBundle.tournament["held-on"] !== input["held-on"];
    let successMessage = "大会情報を端末内へ保存しました。";
    if (structureChanged) {
      successMessage = "大会形式を変更し、対戦構造を再生成しました。結果入力を開始できます。採用ベイは後から登録できます。";
    } else if (dateChanged && targetBundle.tournament["finalized-at"]) {
      successMessage = "開催日を変更し、全確定大会のレートを再計算しました。";
    }

    await runBusy(async () => {
      const wasFinalized = !!targetBundle.tournament["finalized-at"];
      const nextBundle = buildEditedTournamentBundle(targetBundle, input, currentTimestamp(), structureChanged);
      let nextData = replaceTournamentBundle(data, nextBundle);
      if (wasFinalized && (structureChanged || dateChanged)) {
        nextData = await recalculateWorkspaceInWorker(nextData);
      }
      setData(nextData);
      if (structureChanged) {
        setSelectedTournamentId(nextBundle.tournament["tournament-id"]);
        setCurrentPage("matches");
      }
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
      const updated = buildTournamentBeyEdit(existingBundle, tournament, currentTimestamp());
      setData((currentData) => replaceTournamentBundle(currentData, updated));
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

  async function handleSaveMatch(tournamentId: string, match: MatchRecord) {
    await runBusy(async () => {
      const targetBundle = data.tournaments.find((bundle) => {
        return bundle.tournament["tournament-id"] === tournamentId;
      });
      if (!targetBundle) {
        throw new Error("大会が見つかりません。");
      }
      assertCanEditTournament(targetBundle.tournament);
      const updatedBundle = applyWorkspaceMatchResult(targetBundle, match);
      if (updatedBundle.tournament["finalized-at"]) {
        setData(await recalculateWorkspaceInWorker(replaceTournamentBundle(data, updatedBundle)));
        return;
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
      const updatedBundle = finalizeWorkspacePreliminary(existing, tournament, matches);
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
      const finalizedBundle = finalizeWorkspaceTournament(existing);
      setData(await recalculateWorkspaceInWorker(replaceTournamentBundle(data, finalizedBundle)));
    }, "大会を確定し、レートを更新しました。スコアと採用ベイは公開時に月単位で暗号化されます。");
  }

  async function handleSavePartsDraft(nextPartsData: PartsData, shouldPublish = false) {
    assertCanManageGlobal();
    if (!isStaticWorkspace) {
      const saved = savePartsDraft(nextPartsData);
      setPartsData(saved);
      setPartsDirty(true);
      setStatus("パーツ変更を端末内へ保存しました。公開サイトへの反映は「公開」から実行してください。");
      return;
    }
    const isCurrentSave = refreshGate.capture();
    let savedToken = "";
    await runBusy(async () => {
      const updated = { ...nextPartsData, "updated-at": currentTimestamp() };
      savedToken = await persistMasterDraft("master", { kind: "parts", parts: updated }, isCurrentSave);
      // 遅い下書きの保存完了は、別の読み込みや終了後の端末に適用しません。
      if (!isCurrentSave()) return;
      setPartsData(savePartsDraft(updated, updated["updated-at"]));
      setPartsDirty(true);
    }, "パーツ情報をFirestoreへ一時保存しました。公開は行っていません。", isCurrentSave);
    if (isCurrentSave() && shouldPublish && !!savedToken) await handlePublishMasterDraft(savedToken);
  }

  async function handleSaveNotice(input: NoticeDraftInput, shouldPublish = false) {
    assertCanManageGlobal();
    const notice = buildWorkspaceNotice(input, data.notices, currentTimestamp());
    const applyLocal = () => setData(current => ({
      ...current, notices: applyWorkspaceNoticeDraft(current.notices, notice["notice-id"], notice),
    }));
    if (isStaticWorkspace) {
      const isCurrentSave = refreshGate.capture();
      let savedToken = "";
      await runBusy(async () => {
        savedToken = await persistMasterDraft(notice["notice-id"], { kind: "notice", notice }, isCurrentSave);
        if (isCurrentSave()) applyLocal();
      }, "お知らせをFirestoreへ一時保存しました。公開は行っていません。", isCurrentSave);
      if (isCurrentSave() && shouldPublish && !!savedToken) await handlePublishMasterDraft(savedToken);
    } else {
      applyLocal();
      setStatus("お知らせを端末内へ保存しました。公開から反映してください。");
    }
  }

  async function handleDeleteNotice(noticeId: string) {
    assertCanManageGlobal();
    const applyLocal = () => setData(current => ({
      ...current, notices: removeWorkspaceNotice(current.notices, noticeId),
    }));
    if (isStaticWorkspace) {
      const isCurrentDelete = refreshGate.capture();
      await runBusy(async () => {
        await persistMasterDraft(noticeId, { kind: "notice", notice: null }, isCurrentDelete);
        if (isCurrentDelete()) applyLocal();
      }, "お知らせの削除予定をFirestoreへ一時保存しました。", isCurrentDelete);
    } else {
      applyLocal();
      setStatus("お知らせを端末内から削除しました。公開から反映してください。");
    }
  }

  async function handleRestoreTerminalDataFromCloud() {
    assertCanManageGlobal();
    if (isStaticWorkspace && activeDraft) throw new Error("一時保存を確定または破棄してください。");
    const shouldRestore = window.confirm(
      isStaticWorkspace
        ? "端末内の大会・お知らせ・選手・パーツ下書きを、現在の確定済み静的データで置き換えます。端末だけにある未公開変更は失われます。続けますか？"
        : "端末内の大会・お知らせ・選手・パーツ下書きを、現在公開中の静的JSONとFirestoreの内容で置き換えます。端末だけにある未公開変更は失われます。続けますか？",
    );
    if (!shouldRestore) {
      return;
    }

    const isCurrentRestore = refreshGate.begin();
    await runBusy(async () => {
      const { restoredData, publishedParts } = await loadTerminalRestoreSnapshot(isStaticWorkspace, {
        ensurePrivateDataKeyDocument, loadConfirmedWorkspace, loadPublishedWorkspaceData, restorePreviewRatingHistory,
        loadConfirmedPlayers, loadPublishedPartsData, assertConfirmedRevision,
      });
      // 再読み込みやログアウトで古くなった復元は、端末にも画面にも反映しません。
      if (!isCurrentRestore()) return;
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
    }, isStaticWorkspace ? "確定済み静的データから端末保存データを復元しました。" : "静的JSONとFirestoreから端末保存データを復元しました。", isCurrentRestore);
  }

  async function handleGenerateStatistics(settings: StatisticsTopNSettings) {
    assertCanManageGlobal();
    if (!partsData) {
      setError("パーツマスターを読み込めていません。");
      return;
    }
    const isCurrentCalculation = refreshGate.capture();
    setIsBusy(true);
    setError("");
    setStatus("");
    try {
      const draft = await generateWorkspaceStatisticsDraft(data.tournaments, partsData, settings);
      // 再読込やログアウト後は、古い計算で端末の下書きを上書きしません。
      if (!isCurrentCalculation()) return;
      saveStatisticsDraft(draft);
      setStatisticsDraft(draft);
      setStatus("公開用の統計データを生成しました。「公開」からHostingへ反映できます。");
    } catch (caughtError) {
      if (!isCurrentCalculation()) return;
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
      const { publishHostingWorkspace } = await import("@workspace/features/legacy-hosting/publishHostingWorkspace");
      await publishHostingWorkspace({ data, partsData, accessToken, onProgress, kind: "tournaments" });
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
      const { publishHostingWorkspace } = await import("@workspace/features/legacy-hosting/publishHostingWorkspace");
      const { publishData, ratingState } = await publishHostingWorkspace({
        data, partsData, accessToken, onProgress, kind: "all", statistics: statisticsDraft.data,
      });
      markPartsDraftPublished();
      setPartsDirty(false);
      setPublishedRatingState(buildPublicRatingStateData(publishData.players, ratingState));
      setData(publishData);
    } finally {
      setIsBusy(false);
    }
  }


  /** 選手・パーツ・お知らせの固定下書きだけを確定し、配信失敗時も同じ申請を再利用します。 */
  async function handlePublishMasterDraft(expectedDraftToken = activeDraft?.document["draft-token"]) {
    const session = readWorkspacePublicationSession(apiBaseUrl, access.uid);
    if (!session) {
      setError("管理者ログイン・検証用APIを確認してください。");
      return;
    }
    setIsBusy(true);
    setError("");
    setStatus("");
    try {
      await publishWorkspaceMaster({
        ...session, uid: access.uid, expectedDraftToken,
        assertCanManageGlobal, loadConfirmedWorkspace, refreshData, onActiveDraft: setActiveDraft,
        onDraftToken: (key, token) => setMasterDraftTokens({ [key]: token }),
        onStatus: setStatus, onError: setError,
      });
    } finally {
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
    const session = readWorkspacePublicationSession(apiBaseUrl, access.uid);
    const bundle = data.tournaments.find(item => item.tournament["tournament-id"] === selectedTournamentId);
    const revision = data["cloudflare-preview-revision"];
    if (!session || !bundle || !revision) {
      setError("管理者ログイン・対象大会・公開基準を確認してください。");
      return;
    }
    // 未確定大会などの事前条件も、共通のエラー表示で利用者へ伝えます。
    setIsBusy(true);
    setError("");
    setStatus("");
    try {
      await publishWorkspaceTournament({
        ...session, uid: access.uid, bundle, revision, draftToken: draftTokens[selectedTournamentId],
        assertCanEditTournament,
        currentDraftTargetKey: () => currentDraftTargetKey("tournament-drafts", selectedTournamentId, revision),
        loadConfirmedWorkspace, refreshData, recover: handleRecoverTournamentPublication,
        onActiveDraft: setActiveDraft, onDraftToken: token => setDraftTokens({ [selectedTournamentId]: token }),
        onError: setError, onStatus: setStatus, onProgress,
      });
    } finally {
      setIsBusy(false);
    }
  }

  /** 読込失敗画面からも、固定された大会申請だけを使って公開を再試行します。 */
  async function handleRecoverTournamentPublication(onProgress: (message: string) => void = setStatus): Promise<void> {
    const session = readWorkspacePublicationSession(apiBaseUrl, access.uid);
    if (!session) {
      setError("管理者ログイン・検証用APIを確認してください。");
      return;
    }
    setIsBusy(true);
    setError("");
    try {
      await recoverTournamentPublication({
        ...session, uid: access.uid,
        loadConfirmedWorkspace, refreshData, onProgress,
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : "大会の公開復旧に失敗しました。");
    } finally {
      setIsBusy(false);
    }
  }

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
