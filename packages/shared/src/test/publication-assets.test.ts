// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { buildPublicationAssets } from "../publication-assets";
import { decryptJson } from "../crypto";
import type { MonthlyTournamentPrivateEntry, PrivateDataKeyDocument } from "../types";
import type { TournamentAssetInput } from "../tournament-asset.mjs";

describe("buildPublicationAssets", () => {
  it("generates encrypted tournament JSON and hashes the exact UTF-8 bytes", async () => {
    // Worker側の既存合成大会と同じデータを使います。
    const snapshot = JSON.parse(await readFile(new URL("../../../../cloudflare-data/fixtures/sample-snapshot.json", import.meta.url), "utf8")) as TournamentAssetInput;
    const key = Buffer.alloc(32, 17).toString("base64");
    const keyDocument: PrivateDataKeyDocument = {
      "active-key-id": "test", keys: { test: key }, "updated-at": "",
    };
    const files = { "/data/notices.json": '{"notices":[]}' };
    const result = await buildPublicationAssets({ tournaments: [snapshot], files, keyDocument });
    const path = "/data/tournaments/2026-11/sample-2026-11.json";
    const data = JSON.parse(result.files[path]);
    const privateData = await decryptJson<MonthlyTournamentPrivateEntry>(data["private-data"], key);
    expect(Object.values(privateData.results)).toEqual([[4, 2]]);
    expect(data["public-data"]["owner-uid"]).toBeUndefined();
    const entry = result.manifest[path];
    expect(entry.size).toBe(Buffer.byteLength(result.files[path]));
    expect(Buffer.from(result.contents.get(entry.hash) ?? "", "base64").toString("utf8")).toBe(result.files[path]);
    expect(Object.keys(files)).toEqual(["/data/notices.json"]);
  });
});
