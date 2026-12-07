// 機能間の循環と、公開・共通コードから管理画面への逆向き依存を検出する。
module.exports = {
  forbidden: [
    { name: "no-circular", severity: "warn", from: {}, to: { circular: true } },
    { name: "public-no-workspace", severity: "error", from: { path: "^apps/public-web/" }, to: { path: "^apps/workspace-web/" } },
    { name: "packages-no-apps", severity: "error", from: { path: "^packages/" }, to: { path: "^apps/" } },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(^|/)(node_modules|dist|coverage|quality-reports)(/|$)" },
    tsConfig: { fileName: "tsconfig.json" },
  },
};
