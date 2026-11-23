import type { CloudflarePreviewSaveResult, CloudflarePreviewSnapshot } from "@workspace/features/publish/types";

/**
 * Cloudflareの検証専用Workerへ確定済み大会を送信します。
 * APIのURLとFirebase IDトークンは呼び出し元が指定します。
 * 本番のFirebase Hostingへ公開する処理とは独立しています。
 */
export async function saveCloudflarePreviewSnapshots(
  apiBaseUrl: string,
  idToken: string,
  snapshots: CloudflarePreviewSnapshot[],
  onProgress: (message: string) => void,
): Promise<CloudflarePreviewSaveResult[]> {
  const baseUrl = apiBaseUrl.trim().replace(/\/$/, "");
  const isHttpsUrl = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(baseUrl);
  if (!isHttpsUrl || !idToken) {
    throw new Error("Cloudflare検証用APIのURLまたは認証情報が不正です。");
  }
  if (!snapshots.length) {
    throw new Error("保存可能な確定済み大会がありません。");
  }

  const results: CloudflarePreviewSaveResult[] = [];
  for (const [index, snapshot] of snapshots.entries()) {
    // 一度に全件送らず、大会ごとの成功・失敗を明示します。
    const tournamentId = snapshot.tournament["tournament-id"];
    onProgress(`Cloudflare検証用R2に保存中 (${index + 1}/${snapshots.length}): ${tournamentId}`);
    const response = await fetch(`${baseUrl}/api/preview/snapshots`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${idToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(snapshot),
    });

    if (!response.ok) {
      // 認証情報や秘密項目をエラーログへ出さず、対象大会だけを報告します。
      throw new Error(`Cloudflare検証保存に失敗しました: ${tournamentId} (HTTP ${response.status})`);
    }
    const result: CloudflarePreviewSaveResult = await response.json();
    const isMatchingTournament = result["tournament-id"] === tournamentId;
    const isPreviewKey = /^preview\/snapshots\/[0-9a-f-]{36}\.json$/.test(result["object-key"] ?? "");
    if (!isMatchingTournament || !isPreviewKey) {
      throw new Error(`Cloudflare検証保存の応答が不正です: ${tournamentId}`);
    }
    results.push(result);
  }

  onProgress(`Cloudflare検証用R2への保存完了: ${results.length}大会（公開JSONは未更新）`);
  return results;
}
