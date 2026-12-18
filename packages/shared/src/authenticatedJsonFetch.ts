interface AuthenticatedJsonRequest {
  method?: "GET" | "POST";
  body?: object;
  signal?: AbortSignal;
}

/** 照合済みの接続先へ、キャッシュや転送を使わず認証付きのHTTP要求だけを作る。 */
export function fetchAuthenticatedJson(
  url: string,
  token: string,
  { method, body, signal }: AuthenticatedJsonRequest,
): Promise<Response> {
  return fetch(url, {
    ...(method ? { method } : {}),
    headers: { authorization: "Bearer " + token, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
    redirect: "error",
    ...(signal ? { signal } : {}),
  });
}
