import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@shared": fileURLToPath(new URL("./packages/shared/src", import.meta.url)),
      "@core": fileURLToPath(new URL("./packages/tournament-core/src", import.meta.url)),
      "@public": fileURLToPath(new URL("./apps/public-web/src", import.meta.url)),
      "@workspace": fileURLToPath(new URL("./apps/workspace-web/src", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["**/test/**/*.test.{ts,tsx}"],
    // 通常テストとカバレッジ実行の対象を揃え、未実行のソースも集計します。
    coverage: {
      provider: "v8",
      include: ["apps/**/src/**/*.{ts,tsx}", "packages/**/src/**/*.{ts,mjs}"],
      exclude: ["**/test/**", "**/*.test.*", "**/*.d.ts"],
      reporter: ["text", "json-summary"],
      reportsDirectory: "coverage/vitest",
    },
  },
});
