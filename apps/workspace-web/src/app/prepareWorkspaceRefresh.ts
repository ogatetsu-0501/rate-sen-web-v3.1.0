import { readWhilePublicationReflects } from "@workspace/features/publish/publicationReflection";
import { canManageGlobalData } from "@shared/access";
import type { WorkspaceAccess } from "@shared/types";
import type { loadStaticPublicationStatus } from "@workspace/features/publish/staticPublicationClient";
import { loadPartsDraft, loadPublishedPartsData } from "@workspace/features/parts/partsStore";
import { applyWorkspaceDraftOnLoad } from "@workspace/features/workspace-drafts/applyWorkspaceDraftOnLoad";
import { loadActiveWorkspaceDraft } from "@workspace/features/workspace-drafts/firestoreDrafts";
import { rebaseWorkspaceDraft } from "@workspace/features/workspace-drafts/rebaseWorkspaceDraft";
import { recoverWorkspaceDraftOnLoad } from "@workspace/features/workspace-drafts/recoverWorkspaceDraftOnLoad";
import type { ActiveWorkspaceDraft, PublishedDraftBase } from "@workspace/features/workspace-drafts/types";
import { loadCommittedPlayers } from "@workspace/lib/firebase";
import { loadPublishedRatingState } from "@workspace/lib/publishedWorkspace";
import { loadWorkspaceDraft } from "@workspace/lib/workspaceStore";
import { recalculateWorkspaceInWorker } from "@workspace/lib/workspaceWorkerClient";
import { loadWorkspaceRefreshSnapshot } from "./loadWorkspaceRefreshSnapshot";
import { replaceTournamentBundle } from "./workspaceModel";
import type { createWorkspacePublicationReads } from "./workspacePublicationReads";

interface WorkspaceRefreshOptions {
  access: WorkspaceAccess;
  isStaticWorkspace: boolean;
  isCurrent: () => boolean;
  reads: ReturnType<typeof createWorkspacePublicationReads>;
  loadPublicationStatus: () => ReturnType<typeof loadStaticPublicationStatus>;
  assertCanManageGlobal: () => void;
  onWaiting?: () => void;
  onRecoveredDraft: (draft: ActiveWorkspaceDraft | undefined) => void;
  onDraftSelected: (draft: ActiveWorkspaceDraft | undefined) => void;
}

/** 確定版と下書きを照合し、画面に適用できるスナップショットを準備します。 */
export async function prepareWorkspaceRefresh({
  access, isStaticWorkspace, isCurrent, reads, loadPublicationStatus, assertCanManageGlobal,
  onRecoveredDraft, onDraftSelected, onWaiting = () => {},
}: WorkspaceRefreshOptions) {
  // 端末下書きの有無を先に確認し、初回起動と復元を区別します。
  const [legacyPlayers, localDraft, initialServerDraft] = await Promise.all([
    isStaticWorkspace ? Promise.resolve([]) : loadCommittedPlayers(),
    loadWorkspaceDraft(access.uid, canManageGlobalData(access)),
    isStaticWorkspace ? loadActiveWorkspaceDraft(access.uid) : Promise.resolve(undefined),
  ]);
  if (!isCurrent()) return;

  let serverDraft = await recoverWorkspaceDraftOnLoad({
    isStaticWorkspace, initialServerDraft, uid: access.uid, loadPublicationStatus,
    onActiveDraft: draft => { if (isCurrent()) onRecoveredDraft(draft); },
  });
  if (!isCurrent()) return;

  const readSnapshot = async () => {
    const snapshot = await loadWorkspaceRefreshSnapshot({
      isStaticWorkspace, legacyPlayers, localDraft,
    }, {
      loadConfirmedWorkspace: reads.loadConfirmedWorkspace,
      restorePreviewRatingHistory: reads.restorePreviewRatingHistory,
      loadConfirmedPlayers: reads.loadConfirmedPlayers,
      recalculateWorkspaceInWorker,
      loadLegacyPublishedRatingState: loadPublishedRatingState,
    });
    if (!isCurrent()) return;

    const { allowInitialParts, loadedData } = snapshot;
    // パーツまで読めてから公開版を照合し、下書き適用前の原本を比較基準として保持します。
    const loadedParts = isStaticWorkspace && !allowInitialParts
      ? await loadPublishedPartsData()
      : await loadPartsDraft(allowInitialParts);
    if (!isCurrent()) return;
    const revision = loadedData["cloudflare-preview-revision"] ?? 0;
    await reads.assertConfirmedRevision(revision);
    if (!isCurrent()) return;

    return { snapshot, loadedParts, revision };
  };
  const prepared = isStaticWorkspace
    ? await readWhilePublicationReflects(readSnapshot, isCurrent, onWaiting)
    : await readSnapshot();
  if (!prepared || !isCurrent()) return;
  const { loadedParts, revision, snapshot } = prepared;
  const { committed, currentPublishedRatingState, resolvedLoadState, loadedData } = snapshot;
  const nextBase: PublishedDraftBase = { revision, data: loadedData, parts: loadedParts };
  const didRebase = isStaticWorkspace && !!serverDraft && serverDraft.document["base-revision"] !== revision;
  if (didRebase && serverDraft) {
    serverDraft = await rebaseWorkspaceDraft({
      access, draft: serverDraft, nextBase, committed, loadPublicationStatus, assertCanManageGlobal,
    });
  }
  if (!isCurrent()) return;

  // 復元に失敗しても、画面が対象の下書きを明示して復旧できるよう先に知らせます。
  onDraftSelected(serverDraft);
  const restored: Awaited<ReturnType<typeof applyWorkspaceDraftOnLoad>> = serverDraft
    ? await applyWorkspaceDraftOnLoad({
      access, serverDraft, committed, loadedData, loadedParts,
      replaceTournamentBundle, recalculateWorkspaceInWorker,
    })
    : { data: loadedData, parts: loadedParts };
  if (!isCurrent()) return;

  return {
    serverDraft, nextBase, didRebase, committed, currentPublishedRatingState, resolvedLoadState,
    loadedData: restored.data, loadedParts: restored.parts, navigation: restored.navigation,
  };
}
