import { loadStaticPublicationStatus } from "./staticPublicationClient";
import { readWorkspacePublicationSession } from "./workspacePublicationSession";

/** 公開状態だけを読み込み、端末下書きの基準番号は変更しません。 */
export async function readWorkspacePublicationStatus(apiBaseUrl: string, uid: string) {
  const session = readWorkspacePublicationSession(apiBaseUrl, uid);
  if (!session) {
    throw new Error("検証用APIの設定または管理者権限を確認してください。");
  }
  let token: string;
  try {
    token = await session.getIdToken();
  } catch {
    throw new Error("公開状態を読み込むための管理者ログイン情報を確認できませんでした。");
  }
  return loadStaticPublicationStatus(session.apiBaseUrl, token);
}
