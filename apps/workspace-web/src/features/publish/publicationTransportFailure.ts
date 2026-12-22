// Keep the original rejection for callers; only the display boundary reads this provenance.
const postTransportFailures = new WeakSet<object>();

export function markPublicationPostTransportFailure(error: unknown): void {
  if (typeof error === "object" && error !== null) postTransportFailures.add(error);
}

export function publicationFailureMessage(error: unknown, fallback: string): string {
  return error instanceof Error && !postTransportFailures.has(error) ? error.message : fallback;
}
