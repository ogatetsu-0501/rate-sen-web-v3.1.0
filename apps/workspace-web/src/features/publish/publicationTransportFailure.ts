// Keep the original rejection for callers; only the display boundary reads this provenance.
const postTransportFailures = new WeakSet<object>();

export function markPublicationPostTransportFailure(error: unknown): void {
  if (typeof error === "object" && error !== null) postTransportFailures.add(error);
}

export function publicationFailureMessage(error: unknown, fallback: string): string {
  return error instanceof Error && !postTransportFailures.has(error) ? error.message : fallback;
}

/** 確定切替前に選手削除の保護条件で拒否された場合のみ。通信失敗とは区別します。 */
export class PlayerDeletionRejected extends Error {}
