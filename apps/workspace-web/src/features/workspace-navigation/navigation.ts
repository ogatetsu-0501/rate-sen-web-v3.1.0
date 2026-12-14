/** Cloudflareのみ管理対象ごとに集約し、Firebaseの旧タブは維持します。 */
const FIREBASE_NAVIGATION = [
  ["players", "選手"], ["parts", "パーツ"], ["tournaments", "大会"],
  ["beys", "ベイ登録"], ["matches", "結果"], ["export", "出力"],
  ["notices", "お知らせ"], ["statistics", "統計"], ["publish", "公開"],
  ["admin-users", "管理者"],
] as const;

export type WorkspacePageKey = (typeof FIREBASE_NAVIGATION)[number][0];

const CLOUDFLARE_NAVIGATION = [
  ["export", "出力"], ["players", "選手"], ["parts", "パーツ管理"],
  ["tournaments", "大会"], ["notices", "お知らせ"], ["admin-users", "管理者"],
] as const satisfies ReadonlyArray<readonly [WorkspacePageKey, string]>;
const SUPER_ADMIN_PAGES = new Set<WorkspacePageKey>(["parts", "notices", "statistics", "publish", "admin-users"]);

export function workspaceNavigation(isCloudflare: boolean, isSuperAdmin: boolean) {
  const pages = isCloudflare ? CLOUDFLARE_NAVIGATION : FIREBASE_NAVIGATION;
  return pages.filter(([page]) => isSuperAdmin || !SUPER_ADMIN_PAGES.has(page));
}

/** 旧コントローラーの画面遷移先を統合タブへ読み替えます。 */
export function workspaceActivePage(page: WorkspacePageKey, isCloudflare: boolean): WorkspacePageKey {
  if (!isCloudflare) return page;
  const isTournamentPage = ["beys", "matches", "statistics", "publish"].includes(page);
  return isTournamentPage ? "tournaments" : page;
}

/** タブと接続モードから表示する画面を決めます。更新権限は各操作でも検証します。 */
export function workspaceScreens(
  page: WorkspacePageKey,
  isCloudflare: boolean,
  isSuperAdmin: boolean,
  showTournamentWorkflow: boolean,
) {
  const canShowAdminPage = isSuperAdmin && SUPER_ADMIN_PAGES.has(page);
  const isTournamentsPage = workspaceActivePage(page, isCloudflare) === "tournaments";
  const hasIntegratedWorkflow = isCloudflare && isTournamentsPage && showTournamentWorkflow;
  return {
    players: page === "players",
    parts: canShowAdminPage && page === "parts",
    tournaments: isTournamentsPage,
    matches: hasIntegratedWorkflow || (!isCloudflare && page === "matches"),
    beys: hasIntegratedWorkflow || (!isCloudflare && page === "beys"),
    export: page === "export",
    notices: canShowAdminPage && page === "notices",
    statistics: canShowAdminPage && !isCloudflare && page === "statistics",
    adminUsers: canShowAdminPage && page === "admin-users",
    publish: canShowAdminPage && !isCloudflare && page === "publish",
  };
}
