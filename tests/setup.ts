import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// 各テスト後にReactの描画結果を必ず破棄し、次のテストへDOMを持ち越さないようにします。
afterEach(() => {
  cleanup();
});
