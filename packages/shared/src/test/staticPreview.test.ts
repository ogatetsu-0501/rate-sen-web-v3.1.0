import { expect, it } from "vitest";
import { isParallelStaticPreview } from "../staticPreview";

it("Cloudflareの接続先あり・認証有効化前だけ並行稼働モードになる", () => {
  expect(isParallelStaticPreview(undefined, undefined)).toBe(false);
  expect(isParallelStaticPreview("", "false")).toBe(false);
  expect(isParallelStaticPreview("https://example.workers.dev", undefined)).toBe(true);
  expect(isParallelStaticPreview("https://example.workers.dev", "false")).toBe(true);
  expect(isParallelStaticPreview("https://example.workers.dev", "true")).toBe(false);
});
