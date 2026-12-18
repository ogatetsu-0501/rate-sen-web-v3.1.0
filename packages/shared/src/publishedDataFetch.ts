/** 公開JSONの読取り用。ステータスや内容の確認はデータを使う側で行う。 */
export function fetchPublishedDataResponse(baseUrl: string | undefined, path: string, signal?: AbortSignal): Promise<Response> {
  const root = (baseUrl ?? "").replace(/\/$/, "");
  return fetch(root + path, { cache: "no-store", ...(signal ? { signal } : {}) });
}

/** 必須の公開JSON。レスポンスの構造は呼び出し側の検証へ渡します。 */
export async function fetchRequiredPublishedJson(
  baseUrl: string | undefined,
  path: string,
  label: string,
  signal?: AbortSignal,
): Promise<unknown> {
  const response = await fetchPublishedDataResponse(baseUrl, path, signal);
  return readPublishedJson(response, status => `${label}を取得できませんでした (${status})。`);
}

/** 取得済みの必須応答を読み取ります。任意の404の分岐は呼び出し側に残します。 */
export async function readPublishedJson(
  response: Response,
  statusError: (status: number) => string,
): Promise<unknown> {
  if (!response.ok) {
    throw new Error(statusError(response.status));
  }
  return response.json();
}
