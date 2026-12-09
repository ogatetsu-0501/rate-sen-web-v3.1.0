// 機能間の循環と、公開・共通コードから管理画面への逆向き依存を検出する。
module.exports = {
  forbidden: [
    { name: "no-circular", severity: "warn", from: {}, to: { circular: true } },
    { name: "public-no-workspace", severity: "error", from: { path: "^apps/public-web/" }, to: { path: "^apps/workspace-web/" } },
    { name: "app-no-legacy-r2", severity: "error", from: { path: "^apps/(public-web|workspace-web)/src/", pathNot: "/test/" }, to: { path: "^apps/workspace-web/legacy/" } },
    { name: "feature-no-app-composition", severity: "error", from: { path: "^apps/(public-web|workspace-web)/src/features/", pathNot: "/(?:test|__tests__)/|\\.(?:test|spec)\\." }, to: { path: "^apps/(public-web|workspace-web)/src/app/" } },
    { name: "app-no-core-barrel", severity: "error", from: { path: "^apps/(public-web|workspace-web)/src/", pathNot: "/(?:test|__tests__)/|\\.(?:test|spec)\\." }, to: { path: "^packages/tournament-core/src/index\\.ts$" } },
    { name: "packages-no-apps", severity: "error", from: { path: "^packages/" }, to: { path: "^apps/" } },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(^|/)(node_modules|dist|coverage|quality-reports)(/|$)" },
    tsConfig: { fileName: "tsconfig.json" },
  },
};
