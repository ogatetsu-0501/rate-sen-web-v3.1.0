import type { WorkspacePageKey } from "@workspace/types/workspaceType";

/** Cloudflareのみ管理対象ごとに集約し、Firebaseの旧タブは維持します。 */
const FIREBASE_NAVIGATION = [
  ["players", "選手"], ["parts", "パーツ"], ["tournaments", "大会"],
  ["beys", "ベイ登録"], ["matches", "結果"], ["export", "出力"],
  ["notices", "お知らせ"], ["statistics", "統計"], ["publish", "公開"],
  ["admin-users", "管理者"],
] as const;
const CLOUDFLARE_NAVIGATION = [
  ["export", "出力"], ["players", "選手"], ["parts", "パーツ管理"],
  ["tournaments", "大会"], ["notices", "お知らせ"], ["admin-users", "管理者"],
] as const;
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
