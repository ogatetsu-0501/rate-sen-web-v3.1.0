import type { InitialPublishedWorkspaceResult } from "@workspace/lib/publishedWorkspace";

type ConfirmedWorkspaceData = Extract<InitialPublishedWorkspaceResult, { state: "ready" }>["data"];

/** 空の確定公開版のレスポンスを、テストごとに独立したデータとして作ります。 */
export function createConfirmedWorkspaceData(revision: number): ConfirmedWorkspaceData {
  return { tournaments: [], notices: [], "rating-state": null, "cloudflare-preview-revision": revision };
}
