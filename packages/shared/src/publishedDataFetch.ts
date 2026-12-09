/** 公開JSONの読取り用。ステータスや内容の確認はデータを使う側で行う。 */
export function fetchPublishedDataResponse(baseUrl: string | undefined, path: string): Promise<Response> {
  const root = (baseUrl ?? "").replace(/\/$/, "");
  return fetch(root + path, { cache: "no-store" });
}

/** 必須の公開JSON。レスポンスの構造は呼び出し側の検証へ渡します。 */
export async function fetchRequiredPublishedJson(
  baseUrl: string | undefined,
  path: string,
  label: string,
): Promise<unknown> {
  const response = await fetchPublishedDataResponse(baseUrl, path);
  if (!response.ok) {
    throw new Error(`${label}を取得できませんでした (${response.status})。`);
  }
  return response.json();
}
