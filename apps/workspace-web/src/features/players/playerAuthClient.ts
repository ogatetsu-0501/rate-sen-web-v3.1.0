import { STATIC_PUBLICATION_PATHS as PATHS } from "@shared/static-publication-paths.mjs";
import { validateConnection } from "@workspace/features/publish/cloudflarePublicationProtocol";
import type { PlayerAuthChange, PlayerAuthResponse, PlayerAuthSettingsContext } from "./types";

/** 認証専用APIだけを使用し、旧公開経路への再送は行いません。 */
export async function requestPlayerAuth(
  context: PlayerAuthSettingsContext,
  playerId: string,
  change?: PlayerAuthChange,
): Promise<PlayerAuthResponse> {
  const valid = /^[a-zA-Z0-9_-]{1,128}$/.test(playerId)
    && Number.isSafeInteger(context.revision) && context.revision >= 1
    && (!change || change["player-id"] === playerId);
  if (!valid) throw new Error("認証設定の取得条件が不正です。");
  const token = await context.user.getIdToken();
  const base = validateConnection(context.baseUrl, token);
  const url = base + PATHS.playerPrefix + playerId + "/auth?revision=" + context.revision;
  const response = await fetch(url, {
    method: change ? "POST" : "GET",
    headers: { authorization: "Bearer " + token, ...(change ? { "content-type": "application/json" } : {}) },
    ...(change ? { body: JSON.stringify(change) } : {}),
    cache: "no-store", redirect: "error",
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { error?: unknown } | null;
    const message = typeof error?.error === "string" && error.error.length <= 200
      ? error.error : "認証設定を確認できません。";
    throw new Error(message);
  }

  // 別選手・別リビジョンや入力と異なる確定応答は受け入れません。
  const result = await response.json() as PlayerAuthResponse;
  const auth = result?.auth;
  const validAuth = auth === null || (!!auth && Object.keys(auth).length === 3
    && typeof auth["login-id"] === "string" && typeof auth["firebase-uid"] === "string"
    && typeof auth["is-login-enabled"] === "boolean");
  const matches = result?.revision === context.revision && result["player-id"] === playerId && validAuth
    && (change ? !!auth && typeof result.changed === "boolean" && auth["login-id"] === change["login-id"]
      && auth["is-login-enabled"] === change["is-login-enabled"] : !Object.hasOwn(result, "changed"));
  if (!matches) throw new Error("認証設定の応答が一致しません。再読み込みしてください。");
  return result;
}
