export class PublicationRequestError extends Error {
  /** @param {string} message */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** 全体公開は既存管理画面と同じくスーパー管理者のみに許可します。
 * @param {{ role: string }} admin
 */
export function assertGlobalPublisher(admin) {
  if (admin.role !== "super-admin") {
    throw new PublicationRequestError("全体公開の権限がありません。", 403);
  }
}

export class PublicationConflictError extends Error {
  constructor() {
    super("公開リビジョンが変更されています。最新データを読み直してください。");
    this.name = "PublicationConflictError";
  }
}

