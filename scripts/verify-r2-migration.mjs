import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * R2に配置した移行JSONとローカルのマニフェストをSHA-256で比較します。
 * 読み込みのみ行い、Firestore/R2には書き込みません。
 */
export async function verifyPublishedArchive(manifest, baseUrl, fetcher = fetch) {
  const failures = [];
  const results = [];
  for (const [key, expected] of Object.entries(manifest.files ?? {})) {
    const url = new URL(key, baseUrl.replace(/\/$/, "") + "/");
    const response = await fetcher(url.toString(), { cache: "no-store" });
    if (!response.ok) {
      failures.push({ key, status: response.status, reason: "http-error" });
      continue;
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    const digest = createHash("sha256").update(bytes).digest("hex");
    const matches = expected["sha256"] === digest && expected.bytes === bytes.length;
    results.push({ key, bytes: bytes.length, "sha256": digest, matches });
    if (!matches) {
      failures.push({ key, reason: "sha256-or-length-mismatch" });
    }
  }
  return { status: failures.length ? "failed" : "matched", results, failures };
}

async function main() {
  const args = process.argv.slice(2);
  const index = args.indexOf("--manifest");
  const urlIndex = args.indexOf("--url");
  if (index < 0 || urlIndex < 0 || !args[index + 1] || !args[urlIndex + 1]) {
    throw new Error("使用例: node scripts/verify-r2-migration.mjs --manifest <manifest.json> --url https://<worker-url>");
  }
  const manifest = JSON.parse(await readFile(resolve(args[index + 1]), "utf8"));
  const result = await verifyPublishedArchive(manifest, args[urlIndex + 1]);
  for (const entry of result.results) {
    console.log(entry.matches ? "一致: " + entry.key : "不一致: " + entry.key);
  }
  if (result.status !== "matched") {
    console.error("公開検証失敗: " + JSON.stringify(result.failures));
    process.exitCode = 1;
    return;
  }
  console.log("公開検証成功: 3ファイルのSHA-256とバイト数が一致しました。");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
