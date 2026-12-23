import type { PlayerRecord, RatingStateDocument } from "@shared/types";
import { mergeCommittedAuthFields } from "@workspace/features/players/playerWorkspaceSync";
import type { WorkspaceData, WorkspaceLoadState } from "@workspace/types/workspaceType";
import type { InitialPublishedWorkspaceResult } from "@workspace/lib/publishedWorkspace";
import { EMPTY_DATA } from "./workspaceModel";

interface WorkspaceRefreshInputs {
  isStaticWorkspace: boolean;
  legacyPlayers: PlayerRecord[];
  localDraft: WorkspaceData | null;
}

interface WorkspaceRefreshLoaders {
  loadConfirmedWorkspace: () => Promise<InitialPublishedWorkspaceResult>;
  loadLegacyPublishedRatingState: () => Promise<RatingStateDocument>;
  restorePreviewRatingHistory: (published: Pick<WorkspaceData, "cloudflare-preview-revision">) => Promise<WorkspaceData["rating-replay-history"]>;
  loadConfirmedPlayers: (revision?: number) => Promise<PlayerRecord[]>;
  recalculateWorkspaceInWorker: (data: WorkspaceData) => Promise<WorkspaceData>;
}

/** 接続モードに応じて、下書きを適用する前の大会と選手を読み込みます。 */
export async function loadWorkspaceRefreshSnapshot(
  { isStaticWorkspace, legacyPlayers, localDraft }: WorkspaceRefreshInputs,
  { loadConfirmedWorkspace, loadLegacyPublishedRatingState, restorePreviewRatingHistory, loadConfirmedPlayers, recalculateWorkspaceInWorker }: WorkspaceRefreshLoaders,
) {
  let committed = legacyPlayers;
  let currentPublishedRatingState: RatingStateDocument | null = null;
  let loadedData: WorkspaceData;
  let resolvedLoadState: Extract<WorkspaceLoadState, "ready" | "empty"> = "ready";
  let allowInitialParts = false;

  if (localDraft && !isStaticWorkspace) {
    // 端末下書き優先の場合は公開原本を読み込まないため、比較表示用レートだけを取得します。
    currentPublishedRatingState = await loadLegacyPublishedRatingState().catch(() => null);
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
      // 大会の公開版が確定してから、互いに依存しない2つの読取を開始します。
      const [replayHistory, publishedPlayers] = await Promise.all([
        restorePreviewRatingHistory(initial.data),
        isStaticWorkspace ? loadConfirmedPlayers(initial.data["cloudflare-preview-revision"]) : Promise.resolve(committed),
      ]);
      if (isStaticWorkspace) {
        committed = publishedPlayers;
      }
      currentPublishedRatingState = initial.data["rating-state"];
      loadedData = {
        players: committed,
        "rating-replay-history": replayHistory,
        tournaments: initial.data.tournaments,
        notices: initial.data.notices,
        "rating-state": initial.data["rating-state"],
        "cloudflare-preview-revision": initial.data["cloudflare-preview-revision"],
        ...(initial.data["player-id-floor"] === undefined ? {} : { "player-id-floor": initial.data["player-id-floor"] }),
      };
    }
  }

  return { committed, currentPublishedRatingState, loadedData, resolvedLoadState, allowInitialParts };
}
