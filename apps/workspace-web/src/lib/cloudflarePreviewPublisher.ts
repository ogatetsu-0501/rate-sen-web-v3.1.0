import type { CloudflarePreviewPublicationInput, CloudflarePreviewPublicationResult, CloudflarePreviewSaveResult, CloudflarePreviewSnapshot } from "@workspace/features/publish/types";

/** APIの設定と認証情報を検証し、後続のリクエストで共通利用します。 */
function validateConnection(apiBaseUrl: string, idToken: string): string {
  const baseUrl = apiBaseUrl.trim().replace(/\/$/, "");
  const isHttpsUrl = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(baseUrl);
  if (!isHttpsUrl || !idToken) {
    throw new Error("Cloudflare検証用APIのURLまたは認証情報が不正です。");
  }
  return baseUrl;
}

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
  const baseUrl = validateConnection(apiBaseUrl, idToken);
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

/**
 * 端末の基準リビジョンを確認し、全大会が保存できた場合にだけ公開候補を生成します。
 * 現在のリビジョンを読み直して勝手に基準値を更新することはしません。
 */
export async function stageCloudflarePreviewPublication(
  apiBaseUrl: string,
  idToken: string,
  input: CloudflarePreviewPublicationInput,
  onProgress: (message: string) => void,
): Promise<CloudflarePreviewPublicationResult> {
  const baseUrl = validateConnection(apiBaseUrl, idToken);
  const expectedRevision = input["expected-revision"];
  const isValidRevision = Number.isSafeInteger(expectedRevision) && expectedRevision >= 0;
  if (!isValidRevision || !input.snapshots.length) {
    throw new Error("基準公開リビジョンまたは確定済み大会が不正です。");
  }

  const headers = { authorization: `Bearer ${idToken}`, "content-type": "application/json" };
  const endpoint = `${baseUrl}/api/preview/publications`;
  const conflictMessage = "別の公開候補が確定されています。最新データを確認してから再実行してください。";
  onProgress("公開リビジョンを確認しています…");
  const headResponse = await fetch(endpoint, { headers, cache: "no-store" });
  if (!headResponse.ok) {
    throw new Error(`公開リビジョンを取得できませんでした (HTTP ${headResponse.status})。`);
  }
  const head = await headResponse.json();
  if (head.revision !== expectedRevision) {
    throw new Error(conflictMessage);
  }

  // 途中で失敗した場合は公開候補生成APIを呼びません。
  const saved = await saveCloudflarePreviewSnapshots(baseUrl, idToken, input.snapshots, onProgress);
  onProgress("公開候補JSONを生成・検証しています…");
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      "expected-revision": expectedRevision,
      "snapshot-ids": saved.map(result => result.id),
      masters: input.masters,
    }),
  });
  if (response.status === 409) {
    throw new Error(conflictMessage);
  }
  if (!response.ok) {
    throw new Error(`公開候補の生成に失敗しました (HTTP ${response.status})。`);
  }
  const result: CloudflarePreviewPublicationResult = await response.json();
  const isValidCandidate = result.revision === expectedRevision + 1
    && result.status === "staged"
    && /^preview\/publications\/candidates\/[0-9a-f-]{36}\.json$/.test(result["candidate-key"] ?? "");
  if (!isValidCandidate) {
    throw new Error("公開候補生成の応答が不正です。");
  }
  onProgress(`公開候補リビジョン ${result.revision} をR2に確定しました（サイト未反映）。`);
  return result;
}
