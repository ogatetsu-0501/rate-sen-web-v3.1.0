import { afterEach, expect, it, vi } from "vitest";
import { readWorkspaceConnection } from "../workspaceConnection";

afterEach(() => vi.unstubAllEnvs());

it("接続先なしは旧Hosting互換モード", () => {
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "");
  vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
  expect(readWorkspaceConnection()).toEqual({ mode: "legacy-hosting", apiBaseUrl: "" });
});

it("接続先ありでも認証切替前は閲覧専用", () => {
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", " https://example.workers.dev ");
  vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "false");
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
