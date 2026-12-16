import { PublicationReflectionPending } from "@workspace/features/publish/publicationReflection";
import { isConfirmedPublicationRevision } from "@workspace/features/publish/cloudflarePublicationProtocol";
import type { PlayerRecord, WorkspaceAccess } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { loadStaticPlayers, loadStaticRatingHistory, loadStaticPublicationStatus } from "@workspace/features/publish/staticPublicationClient";
import { ensurePrivateDataKeyDocument, getWorkspaceFirebaseClients, loadCommittedPlayers } from "@workspace/lib/firebase";
import { loadConfirmedStaticWorkspace, loadInitialPublishedWorkspaceData } from "@workspace/lib/publishedWorkspace";

export function createWorkspacePublicationReads({
  access, apiBaseUrl, isStaticWorkspace, loadPublicationStatus,
}: {
  access: WorkspaceAccess;
  apiBaseUrl: string;
  isStaticWorkspace: boolean;
  loadPublicationStatus: () => ReturnType<typeof loadStaticPublicationStatus>;
}) {
  /** 公開大会と同じリビジョンの計算履歴だけを復元し、異なる版の混在を防ぎます。 */
  async function restorePreviewRatingHistory(published: Pick<WorkspaceData, "cloudflare-preview-revision">) {
    if (!apiBaseUrl) return undefined;

    const revision = published["cloudflare-preview-revision"];
    if (!revision) {
      throw new Error("Cloudflare版の公開レート履歴がありません。旧データの移行を完了してください。");
    }
    const user = getWorkspaceFirebaseClients().auth.currentUser;
    if (!user || user.uid !== access.uid) throw new Error("計算履歴の復元には管理者ログインが必要です。");
    const token = await user.getIdToken();
    return loadStaticRatingHistory(apiBaseUrl, token, revision);
  }

  /** Cloudflare版は確定済みの管理用原本も復元し、旧R2へフォールバックしません。 */
  async function loadConfirmedWorkspace() {
    if (!isStaticWorkspace) return loadInitialPublishedWorkspaceData(ensurePrivateDataKeyDocument);
    const user = getWorkspaceFirebaseClients().auth.currentUser;
    if (!apiBaseUrl || !user || user.uid !== access.uid) throw new Error("管理者ログインを確認してください。");
    return loadConfirmedStaticWorkspace(apiBaseUrl, await user.getIdToken(), ensurePrivateDataKeyDocument);
  }

  /** Cloudflare版は公開済み選手だけを復元する。認証連携のための旧Firestore原本は通常読取に使わない。 */
  async function loadConfirmedPlayers(revision?: number): Promise<PlayerRecord[]> {
    if (!isStaticWorkspace) return loadCommittedPlayers();
    const user = getWorkspaceFirebaseClients().auth.currentUser;
    const hasCurrentManager = !!apiBaseUrl && !!user && user.uid === access.uid;
    if (!hasCurrentManager || !revision) throw new Error("確定選手の公開基準を確認してください。");
    return loadStaticPlayers(apiBaseUrl, await user.getIdToken(), revision, access);
  }

  /** 読取途中の公開切替を検出し、異なる版の選手・大会・パーツを基準として保存しない。 */
  async function assertConfirmedRevision(revision: number): Promise<void> {
    if (!isStaticWorkspace) return;
    const state = await loadPublicationStatus();
    if (state.status === "publishing" || (isConfirmedPublicationRevision(state, state.revision) && state.revision !== revision)) {
      throw new PublicationReflectionPending("読み込み中に公開版が変更されました。");
    }
    if (!isConfirmedPublicationRevision(state, revision)) {
      throw new Error("読み込み中に公開版が変更されました。再読み込みしてください。");
    }
  }

  return { restorePreviewRatingHistory, loadConfirmedWorkspace, loadConfirmedPlayers, assertConfirmedRevision };
}
