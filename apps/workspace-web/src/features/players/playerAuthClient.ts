import { withReadDeadline } from "@shared/readDeadline";
import { fetchAuthenticatedJson } from "@shared/authenticatedJsonFetch";
import { STATIC_PUBLICATION_PATHS as PATHS } from "@shared/static-publication-paths.mjs";
import { validateConnection } from "@workspace/features/publish/cloudflarePublicationProtocol";
import type {
  PlayerAuthChange, PlayerAuthReadResponse, PlayerAuthSettingsContext, PlayerAuthState, PlayerAuthWriteResponse,
} from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isPlayerAuthState(value: unknown): value is PlayerAuthState {
  return isRecord(value) && Object.keys(value).length === 3
    && typeof value["login-id"] === "string" && typeof value["firebase-uid"] === "string"
    && typeof value["is-login-enabled"] === "boolean";
}

function requestFailure(change?: PlayerAuthChange): Error {
  return new Error(change ? "認証設定を確認できませんでした。" : "認証設定を取得できませんでした。");
}

async function requestOnce(url: string, token: string, change?: PlayerAuthChange, signal?: AbortSignal): Promise<unknown> {
  const response = await fetchAuthenticatedJson(url, token, { method: change ? "POST" : "GET", body: change, signal })
    .catch(() => { throw requestFailure(change); });
  if (!response.ok) {
    const error: unknown = await response.json().catch(() => null);
    const message = isRecord(error) && typeof error.error === "string" && error.error.length <= 200
      ? error.error : "認証設定を確認できません。";
    throw new Error(message);
  }
  return response.json().catch(() => null);
}

/** 認証専用APIだけを使用し、旧公開経路への再送は行いません。 */
export function requestPlayerAuth(context: PlayerAuthSettingsContext, playerId: string): Promise<PlayerAuthReadResponse>;
export function requestPlayerAuth(context: PlayerAuthSettingsContext, playerId: string, change: PlayerAuthChange): Promise<PlayerAuthWriteResponse>;
export async function requestPlayerAuth(
  context: PlayerAuthSettingsContext,
  playerId: string,
  change?: PlayerAuthChange,
): Promise<PlayerAuthReadResponse | PlayerAuthWriteResponse> {
  const isPlayerAuthRequestValid = /^[a-zA-Z0-9_-]{1,128}$/.test(playerId)
    && Number.isSafeInteger(context.revision) && context.revision >= 1
    && (!change || change["player-id"] === playerId);
  if (!isPlayerAuthRequestValid) throw new Error("認証設定の取得条件が不正です。");
  const token = await context.user.getIdToken().catch(() => { throw requestFailure(change); });
  const base = validateConnection(context.baseUrl, token);
  const url = base + PATHS.playerPrefix + playerId + "/auth?revision=" + context.revision;
  const body = change
    ? await requestOnce(url, token, change)
    : await withReadDeadline("認証設定", signal => requestOnce(url, token, undefined, signal));

  // 別選手・別リビジョンや入力と異なる確定応答は受け入れません。
  const mismatch = "認証設定の応答が一致しません。再読み込みしてください。";
  if (!isRecord(body) || body.revision !== context.revision || body["player-id"] !== playerId
    || (body.auth !== null && !isPlayerAuthState(body.auth))) {
    throw new Error(mismatch);
  }
  const { auth } = body;
  if (!change) {
    if (Object.hasOwn(body, "changed")) throw new Error(mismatch);
    return { revision: context.revision, "player-id": playerId, auth } satisfies PlayerAuthReadResponse;
  }
  if (!auth || typeof body.changed !== "boolean" || auth["login-id"] !== change["login-id"]
    || auth["is-login-enabled"] !== change["is-login-enabled"]) {
    throw new Error(mismatch);
  }
  return { revision: context.revision, "player-id": playerId, auth, changed: body.changed } satisfies PlayerAuthWriteResponse;
}
