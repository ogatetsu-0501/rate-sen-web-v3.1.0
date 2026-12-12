function normalizePath(value: string): string {
  const withLeadingSlash = value.startsWith("/") ? value : `/${value}`;
  return withLeadingSlash.length > 1
    ? withLeadingSlash.replace(/\/+$/, "")
    : withLeadingSlash;
}

/** ビルド時に指定した入口パスと現在URLが一致するかを確認します。 */
export function isWorkspaceEntryPath(): boolean {
  const configuredPath = import.meta.env.VITE_WORKSPACE_ENTRY_PATH;
  if (!configuredPath) {
    return false;
  }
  return normalizePath(window.location.pathname) === normalizePath(configuredPath);
}
