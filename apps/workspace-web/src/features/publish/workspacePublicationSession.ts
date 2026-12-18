import { getWorkspaceFirebaseClients } from "@workspace/lib/firebase";

/** 下書きと公開状態を同じ管理者として扱える場合だけ、API接続と遅延トークン取得を返します。 */
export function readWorkspacePublicationSession(apiBaseUrl: string, expectedUid: string) {
  const user = getWorkspaceFirebaseClients().auth.currentUser;
  if (!apiBaseUrl || !user || user.uid !== expectedUid) return undefined;
  return { apiBaseUrl, getIdToken: () => user.getIdToken() };
}
