import { isConfirmedPublicationRevision } from "@workspace/features/publish/cloudflarePublicationProtocol";
import { readWorkspaceConnection } from "@workspace/lib/workspaceConnection";
import { loadPrivateDataKeyDocument } from "@workspace/lib/firebase/privateData";
import { loadPublishedPartsData } from "@workspace/features/parts/partsStore";
import { loadConfirmedStaticWorkspace } from "@workspace/lib/publishedWorkspace";
import { loadStaticPlayers, loadStaticPublicationStatus, loadStaticRatingHistory } from "@workspace/features/publish/staticPublicationClient";
import type { ParallelPreviewProps, ParallelPreviewData } from "./types";

/** 確定データだけ取得します。下書き・鍵生成・認証編集・公開処理には接続しません。 */
export async function loadParallelPreview({ user, access }: ParallelPreviewProps): Promise<ParallelPreviewData> {
  const { apiBaseUrl: base } = readWorkspaceConnection();
  if (!base || user.uid !== access.uid) throw new Error("管理者ログインと接続先を確認してください。");
  const token = await user.getIdToken();
  const confirmed = await loadConfirmedStaticWorkspace(base, token, loadPrivateDataKeyDocument);
  const revision = confirmed.data["cloudflare-preview-revision"];
  if (!revision) throw new Error("確定公開番号がありません。");

  // 同じ公開番号の選手・レート履歴と公開パーツを読み取ります。
  const [players, history, parts] = await Promise.all([
    loadStaticPlayers(base, token, revision, access),
    loadStaticRatingHistory(base, token, revision),
    loadPublishedPartsData(),
  ]);
  const after = await loadStaticPublicationStatus(base, token);
  if (!isConfirmedPublicationRevision(after, revision)) throw new Error("公開版が変更されました。再読み込みしてください。");
  return { revision, data: { ...confirmed.data, players, "rating-replay-history": history }, parts, history };
}
