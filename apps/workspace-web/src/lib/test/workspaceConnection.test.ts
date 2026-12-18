import { afterEach, expect, it, vi } from "vitest";
import { readWorkspaceConnection } from "../workspaceConnection";

afterEach(() => vi.unstubAllEnvs());

it.each([undefined, ""])("接続先なし（%s）は旧Hosting互換モード", (configuredApi) => {
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", configuredApi);
  vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
  expect(readWorkspaceConnection()).toEqual({ mode: "legacy-hosting", apiBaseUrl: "" });
});

it.each([undefined, "", "false", "TRUE", " true "])("接続先ありでも認証フラグ（%s）が厳密なtrueでなければ閲覧専用", (flag) => {
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", " https://example.workers.dev ");
  vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", flag);
  expect(readWorkspaceConnection()).toEqual({ mode: "static-read-only", apiBaseUrl: "https://example.workers.dev" });
});

it("接続先と認証切替が揃えば現行編集モード", () => {
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://example.workers.dev");
  vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
  expect(readWorkspaceConnection()).toEqual({ mode: "static-active", apiBaseUrl: "https://example.workers.dev" });
});

it("空白だけの接続先を旧Hostingへの切替と誤認しない", () => {
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "   ");
  vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
  expect(readWorkspaceConnection()).toEqual({ mode: "static-read-only", apiBaseUrl: "" });
});
