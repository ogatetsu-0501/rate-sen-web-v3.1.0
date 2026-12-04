import type { CloudflarePreviewDeploymentStatus } from "@workspace/features/publish/types";

/** APIの設定と認証情報を検証し、後続のリクエストで共通利用します。 */
export function validateConnection(apiBaseUrl: string, idToken: string): string {
  const baseUrl = apiBaseUrl.trim().replace(/\/$/, "");
  const isHttpsUrl = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(baseUrl);
  if (!isHttpsUrl || !idToken) {
    throw new Error("Cloudflare検証用APIのURLまたは認証情報が不正です。");
  }
  return baseUrl;
}

/** 公開状態の形式と確定リビジョンを照合します。 */
export function parseDeploymentStatus(value: unknown): CloudflarePreviewDeploymentStatus {
  const state = value as Partial<CloudflarePreviewDeploymentStatus> | null;
  const revision = state?.revision;
  const published = state?.["published-revision"];
  const hasValidRevision = typeof revision === "number" && Number.isSafeInteger(revision) && revision >= 0
    && typeof published === "number" && Number.isSafeInteger(published) && published >= 0 && published <= revision;
  const hasValidStatus = !!state?.status && ["empty", "staged", "publishing", "published", "failed", "activation-uncertain"].includes(state.status);
  if (!state || !hasValidRevision || !hasValidStatus || typeof state["updated-at"] !== "string"
    || typeof state["error-code"] !== "string") {
    throw new Error("公開状態の応答が不正です。");
  }
  if (state.status === "published" && published !== revision) {
    throw new Error("公開済みリビジョンが一致しません。");
  }
  return state as CloudflarePreviewDeploymentStatus;
}
