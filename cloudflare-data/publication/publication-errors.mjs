/** 固定された業務案内だけをHTTP本文へ出す。依存先の例外とは区別する。 */
export class PublicWorkerError extends Error {}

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


/** 既存の一般例外のHTTP分類。利用者向け文言の置き換えとは分ける。
 * @param {unknown} error
 */
export function legacyWorkerErrorStatus(error) {
  return error instanceof SyntaxError || (error instanceof Error && /不足|確認|超え|存在/.test(error.message))
    ? 400 : 401;
}
