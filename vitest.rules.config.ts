import { defineConfig } from "vitest/config";

/** Firebase Emulatorへ接続するSecurity Rules専用テスト設定です。 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/firestore-rules.test.ts", "tests/firestore-player-auth-rest.test.mjs"],
    testTimeout: 20_000,
  },
});
