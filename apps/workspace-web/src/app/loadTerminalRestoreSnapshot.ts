import type { PartsData, PlayerRecord, PrivateDataKeyDocument, RatingReplayHistory } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import type { InitialPublishedWorkspaceResult } from "@workspace/lib/publishedWorkspace";

export type TerminalRestoreSnapshot = Awaited<ReturnType<typeof loadTerminalRestoreSnapshot>>;

type PublishedWorkspace = Pick<WorkspaceData, "tournaments" | "notices" | "rating-state" | "cloudflare-preview-revision" | "player-id-floor">;

interface TerminalRestoreSources {
  ensurePrivateDataKeyDocument: () => Promise<PrivateDataKeyDocument>;
  loadConfirmedWorkspace: () => Promise<InitialPublishedWorkspaceResult>;
  loadPublishedWorkspaceData: (key: PrivateDataKeyDocument) => Promise<PublishedWorkspace>;
  restorePreviewRatingHistory: (workspace: PublishedWorkspace) => Promise<RatingReplayHistory | undefined>;
  loadConfirmedPlayers: (revision?: number) => Promise<PlayerRecord[]>;
  loadPublishedPartsData: () => Promise<PartsData>;
  assertConfirmedRevision: (revision: number) => Promise<void>;
}

/** 端末に反映する前に、同じ公開基準から復元用データを揃えます。 */
export async function loadTerminalRestoreSnapshot(isStaticWorkspace: boolean, sources: TerminalRestoreSources) {
  const {
    ensurePrivateDataKeyDocument, loadConfirmedWorkspace, loadPublishedWorkspaceData, restorePreviewRatingHistory,
    loadConfirmedPlayers, loadPublishedPartsData, assertConfirmedRevision,
  } = sources;
  const confirmed = isStaticWorkspace ? await loadConfirmedWorkspace() : undefined;
  if (confirmed?.state === "empty") throw new Error("確定公開版がありません。");
  // 現行版は復元に鍵が必要になったときだけ、確定版の読込側で取得します。
  const published = confirmed?.data ?? await loadPublishedWorkspaceData(await ensurePrivateDataKeyDocument());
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
    ...(published["player-id-floor"] === undefined ? {} : { "player-id-floor": published["player-id-floor"] }),
  };

  return { restoredData, publishedParts };
}
