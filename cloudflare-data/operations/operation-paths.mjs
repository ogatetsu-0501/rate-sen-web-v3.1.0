/** Workerでは絶対パス、CLIでは運用APIルート相対の同じ定義を使います。 */
export const OPERATIONS_API_ROOT = "/api/preview";
export const OPERATION_SUFFIXES = Object.freeze({
  officialBootstrap: "/static-migration/official-bootstrap",
  verify: "/static-migration/verify",
  officialResync: "/static/official-resync",
  officialResyncReceipt: "/static/official-resync/receipt",
  officialResyncReconcile: "/static/official-resync/reconcile",
  codeUpdate: "/static/code-update",
  codeUpdateBase: "/static/code-update/base",
  codeUpdateReceipt: "/static/code-update/receipt",
  codeUpdateReconcile: "/static/code-update/reconcile",
  authActivation: "/static/auth-activation",
  writerSecretUpdate: "/static/writer-secret-update",
  r2Retirement: "/static/r2-retirement",
  retiredRatingSchema: "/static/rating-schema",
});
export const OPERATION_PATHS = Object.freeze(Object.fromEntries(
  Object.entries(OPERATION_SUFFIXES).map(([key, path]) => [key, OPERATIONS_API_ROOT + path]),
));
