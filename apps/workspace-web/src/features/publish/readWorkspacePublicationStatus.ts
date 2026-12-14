import { loadStaticPublicationStatus } from "./staticPublicationClient";
import { readWorkspacePublicationSession } from "./workspacePublicationSession";

/** 公開状態だけを読み込み、端末下書きの基準番号は変更しません。 */
export async function readWorkspacePublicationStatus(apiBaseUrl: string, uid: string) {
  const session = readWorkspacePublicationSession(apiBaseUrl, uid);
  if (!session) {
    throw new Error("検証用APIの設定または管理者権限を確認してください。");
  }
  return loadStaticPublicationStatus(session.apiBaseUrl, await session.getIdToken());
}
