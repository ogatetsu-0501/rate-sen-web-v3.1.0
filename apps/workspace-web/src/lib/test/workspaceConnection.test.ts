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

it.each([
  "http://example.workers.dev", "https://example.workers.dev/api", "https://example.workers.dev?mode=qa",
  "https://example.workers.dev/#preview", "https://user@example.workers.dev", "//example.workers.dev",
  "https://example.workers.dev:65536", "invalid",
])("設定済みでも無効な接続先（%s）では読取接続も編集も始めない", (configuredApi) => {
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", configuredApi);
  vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
  expect(readWorkspaceConnection()).toEqual({ mode: "static-read-only", apiBaseUrl: "" });
});

it("有効な検証用 HTTPS オリジンのポートおよび末尾スラッシュを維持する", () => {
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://preview.example:8443/");
  vi.stubEnv("VITE_STATIC_PLAYER_AUTH_ENABLED", "true");
  expect(readWorkspaceConnection()).toEqual({ mode: "static-active", apiBaseUrl: "https://preview.example:8443/" });
});
