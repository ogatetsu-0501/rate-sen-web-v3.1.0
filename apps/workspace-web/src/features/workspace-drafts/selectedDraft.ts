import type { DraftMetadata } from "./types";

/** 一覧取得後に別端末や公開版が変わった場合は、選んだ内容を復元しません。 */
export function assertSelectedDraft(
  document: DraftMetadata,
  selection: { token: string },
  revision: number,
): void {
  if (document["draft-token"] !== selection.token) {
    throw new Error("別端末で一時保存が更新されました。一覧を再取得してください。");
  }
  if (document["base-revision"] !== revision) {
    throw new Error("公開リビジョンの異なる一時保存です。最新公開情報との照合が必要です。");
  }
}
