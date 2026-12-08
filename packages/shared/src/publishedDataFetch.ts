/** 公開JSONの読取り用。ステータスや内容の確認はデータを使う側で行う。 */
export function fetchPublishedDataResponse(baseUrl: string | undefined, path: string): Promise<Response> {
  const root = (baseUrl ?? "").replace(/\/$/, "");
  return fetch(root + path, { cache: "no-store" });
}
