/** 新配信先の認証移行が完了するまでは、旧Firebaseを正本として扱います。 */
export function isParallelStaticPreview(apiBase: string | undefined, authEnabled: string | undefined): boolean {
  return !!apiBase?.trim() && authEnabled !== "true";
}
