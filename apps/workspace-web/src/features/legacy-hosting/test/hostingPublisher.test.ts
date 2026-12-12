import { Blob as NodeBlob } from "node:buffer";
import { createHash, webcrypto } from "node:crypto";
import { CompressionStream as NodeCompressionStream } from "node:stream/web";
import { gunzipSync } from "node:zlib";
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

it("旧Hostingの合成ファイルは圧縮バイトのSHA-256を64桁の16進数で送る", async () => {
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "");
  vi.stubEnv("VITE_DATA_HOSTING_SITE_ID", "synthetic-test");
  vi.stubEnv("VITE_GOOGLE_OAUTH_CLIENT_ID", "synthetic-client");
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("CompressionStream", NodeCompressionStream);
  vi.stubGlobal("crypto", webcrypto);
  const fixture = '{"synthetic":"印刷用"}';
  let sentHash = "";
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/versions")) return Response.json({ name: "sites/synthetic-test/versions/fixture" });
    if (url.endsWith(":populateFiles")) {
      expect(typeof init?.body).toBe("string");
      sentHash = JSON.parse(String(init?.body)).files["/data/fixture.json"];
      expect(sentHash).toMatch(/^[a-f0-9]{64}$/);
      return Response.json({ uploadRequiredHashes: [sentHash], uploadUrl: "https://upload.example.invalid" });
    }
    if (url === "https://upload.example.invalid/" + sentHash) {
      const bytes = Buffer.from(init?.body as ArrayBuffer);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(sentHash);
      expect(gunzipSync(bytes).toString()).toBe(fixture);
      // ハッシュ照合までをモックし、確定・リリースには進まない。
      return new Response(null, { status: 409 });
    }
    throw new Error("Unexpected request in the synthetic test: " + url);
  });
  vi.stubGlobal("fetch", fetcher);
  await expect(deployStaticDataToHosting({ "/data/fixture.json": fixture }, "synthetic-token"))
    .rejects.toThrow("Hostingファイルアップロードに失敗しました (409)");
  expect(fetcher).toHaveBeenCalledTimes(3);
});
