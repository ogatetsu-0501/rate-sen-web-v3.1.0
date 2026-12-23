import { CoordinatorError } from "../publication/static-publication-coordinator.mjs";
import { PublicationConflictError, PublicationRequestError, legacyWorkerErrorStatus } from "../publication/publication-errors.mjs";

/** 読み取り先の呼び出し自体の一般例外だけを、対象ごとの固定文にする。 */
export function withAdminReadAssetErrorMessage(assets, message) {
  if (typeof assets?.fetch !== "function") return assets;
  const read = async operation => {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof Error) || error instanceof SyntaxError
        || error instanceof PublicationRequestError || error instanceof PublicationConflictError || error instanceof CoordinatorError) {
        throw error;
      }
      throw new PublicationRequestError(message, legacyWorkerErrorStatus(error));
    }
  };
  return {
    async fetch(request) {
      const response = await read(() => assets.fetch(request));
      return { ok: response.ok, text: () => read(() => response.text()) };
    },
  };
}
