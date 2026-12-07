import { afterEach, expect, it, vi } from "vitest";
import { deployStaticDataToHosting, requestHostingAccessToken } from "../hostingPublisher";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("Cloudflare接続時は旧HostingのOAuth・ネットワーク要求を開始しない", async () => {
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://example.workers.dev");
  vi.stubEnv("VITE_DATA_HOSTING_SITE_ID", "legacy-test");
  vi.stubEnv("VITE_GOOGLE_OAUTH_CLIENT_ID", "test-client");
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await expect(requestHostingAccessToken()).rejects.toThrow("旧Hostingへ公開できません");
  await expect(deployStaticDataToHosting({}, "dummy")).rejects.toThrow("旧Hostingへ公開できません");
  expect(fetcher).not.toHaveBeenCalled();
});
