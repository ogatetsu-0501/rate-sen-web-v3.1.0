import { OPERATION_SUFFIXES as OP_PATHS } from "./operations/operation-paths.mjs";
import { printCliJson, runCliMain } from "./operations/cli-runtime.mjs";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, basename, relative, resolve, isAbsolute, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOG_PATH, preserveStaticCatalog, readCatalogAsset } from "./storage/static-data-catalog.mjs";
import { PREVIEW_ORIGIN, requestVersionUpdate, validBase, sameBase } from "./static-code-cli.mjs";
import { readMigrationCredentials, signInMigrationAdmin } from "./migration/initial-migration-auth.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** 新しい退避先だけを使用し、既存のバックアップやリポジトリを上書きしません。 */
async function createBackupDirectory(directory) {
  const target = resolve(directory);
  const parent = await realpath(dirname(target));
  const output = join(parent, basename(target));
  const rel = relative(await realpath(ROOT), output);
  const isInside = !rel || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep));
  if (isInside) throw new Error("退避先はGit作業ツリー外に指定してください。");
  await mkdir(output, { mode: 0o700 });
  await mkdir(join(output, "assets"), { mode: 0o700 });
  return output;
}

/** APIによる照合結果と、現在の公開版が同じことを確認します。 */
async function verifyPublished(token, base, fetcher) {
  const result = await requestVersionUpdate(token, OP_PATHS.verify,
    { "expected-revision": base["expected-revision"] }, fetcher);
  const valid = result?.status === "verified" && result.revision === base["expected-revision"]
    && result["catalog-digest"] === base["catalog-digest"]
    && Number.isSafeInteger(result["file-count"]) && result["file-count"] >= 1;
  if (!valid) throw new Error("確定済み配信の照合に失敗しました。");
  return result;
}

/**
 * 公開カタログ・暗号化済み原本を含む全JSONを取得します。
 * 全件照合と再読込が完了するまで、完成済みreport.jsonは作成しません。
 * 秘密鍵・管理者トークン・復号した選手情報は保存しません。
 */
export async function backupStaticData(token, directory, fetcher = fetch) {
  const base = await requestVersionUpdate(token, OP_PATHS.codeUpdateBase, undefined, fetcher);
  if (!validBase(base)) throw new Error("基準公開版が不正です。");
  const state = { revision: base["expected-revision"], "catalog-digest": base["catalog-digest"] };
  const assets = { fetch(request) {
    const pathname = new URL(request.url).pathname;
    // カタログ検証済みのパスだけを固定オリジンから取得。認証ヘッダーは送信しません。
    return fetcher(PREVIEW_ORIGIN + pathname, { method: "GET", cache: "no-store", redirect: "error" });
  } };
  const prepared = await preserveStaticCatalog(assets, state);
  const output = await createBackupDirectory(directory);
  for (const [path, entry] of Object.entries(prepared.manifest)) {
    // 同じハッシュを持つ別パスも個別に照合します。
    const text = path === CATALOG_PATH
      ? Buffer.from(await prepared.get(entry.hash), "base64").toString("utf8")
      : (await readCatalogAsset(assets, prepared.catalog, path)).text;
    const file = join(output, "assets", path.slice(1));
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(file, text, { flag: "wx", mode: 0o600 });
  }

  // ディスクから再取得して、書込み内容と元のカタログの一致を確認します。
  const saved = { async fetch(request) {
    return new Response(await readFile(join(output, "assets", new URL(request.url).pathname.slice(1)), "utf8"));
  } };
  const local = await preserveStaticCatalog(saved, state);
  for (const path of Object.keys(local.catalog.manifest)) await readCatalogAsset(saved, local.catalog, path);

  const verified = await verifyPublished(token, base, fetcher);
  const after = await requestVersionUpdate(token, OP_PATHS.codeUpdateBase, undefined, fetcher);
  if (!sameBase(base, after) || verified["file-count"] !== Object.keys(prepared.manifest).length) {
    throw new Error("退避中に配信版が変更されました。");
  }
  const report = { status: "verified", revision: state.revision, "catalog-digest": state["catalog-digest"],
    active: base["expected-active"], "file-count": verified["file-count"] };
  await writeFile(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return report;
}

async function main(argv) {
  const args = argv;
  if (args.length !== 1 || !args[0]) throw new Error("Usage: node static-backup-cli.mjs <new-backup-directory>");
  const credentials = await readMigrationCredentials(process.stdin);
  const token = await signInMigrationAdmin(process.env.FIREBASE_WEB_API_KEY, credentials);
  const report = await backupStaticData(token, args[0]);
  printCliJson(report);
}

void runCliMain(import.meta.url, main, () => {
  // 外部APIの任意の本文や管理者資格情報はログへ出しません。
  console.error("静的JSON退避を完了できません。report.jsonのないフォルダは使用せず、新規退避先で再検証してください。");
  process.exitCode = 1;
});
