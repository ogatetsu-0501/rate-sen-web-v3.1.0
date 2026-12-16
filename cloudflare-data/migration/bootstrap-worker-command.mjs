import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { bootstrapAssetDiagnostic, collectBootstrapAssets, verifyBootstrapDeployment } from "./bootstrap-worker-assets.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CONFIRMATION = "LEGACY_WRITES_STOPPED";
class BootstrapCommandError extends Error {}
class MissingBootstrapReportError extends BootstrapCommandError {}

/** CLIには自前の案内だけを出し、外部例外の本文や端末上のパスは表示しない。 */
export function bootstrapErrorDiagnostic(error) {
  if (error instanceof BootstrapCommandError) return error.message;
  if (error?.code === "EEXIST") return "退避先が既に存在します。既存の退避を残し、新しいフォルダ名を指定してください。";
  if (error?.code === "ENOENT") return "必要なファイルまたはフォルダがありません。退避先と親フォルダを確認してください。";
  if (error?.code === "EACCES" || error?.code === "EPERM") return "退避先にアクセスできません。操作に必要な権限を確認してください。";
  return bootstrapAssetDiagnostic(error) ?? "退避・照合を完了できません。退避先と接続状態を確認してください。";
}

/** 退避先はGit作業ツリーの外に限定し、既存のディレクトリを上書きしません。 */
function backupPath(input) {
  if (!input) throw new BootstrapCommandError("退避フォルダを指定してください。");
  const output = resolve(input);
  const rel = relative(REPO, output);
  if (!rel || (!isAbsolute(rel) && !rel.startsWith(".." + (process.platform === "win32" ? "\\" : "/")) && rel !== "..")) {
    throw new BootstrapCommandError("Git作業ツリーの外に退避してください。");
  }
  return output;
}

export async function writeBootstrapBackup(output, snapshot) {
  await mkdir(output, { recursive: false, mode: 0o700 });
  const assets = join(output, "assets");
  await mkdir(assets, { mode: 0o700 });
  for (const [path, text] of Object.entries(snapshot.files)) {
    // パスの検証は収集処理で済んでいますが、ローカル書き込み前にも確認します。
    if (!/^\/data\/[a-zA-Z0-9_/-]+\.json$/.test(path) || path.includes("//")) throw new BootstrapCommandError("退避パスが不正です。");
    const target = join(assets, path.slice(1));
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    await writeFile(target, text, { flag: "wx", mode: 0o600 });
  }
  await writeFile(join(assets, "_headers"), snapshot.headers, { flag: "wx", mode: 0o600 });
  await writeFile(join(output, "report.json"), JSON.stringify(snapshot.report, null, 2) + "\n", { flag: "wx", mode: 0o600 });
}

/** 余分なファイルやリンクもアップロードしないよう、完全なツリー一致を確認します。 */
async function listFiles(root, prefix = "") {
  const results = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = prefix + "/" + entry.name;
    const full = join(root, entry.name);
    if (entry.isDirectory()) results.push(...await listFiles(full, path));
    else if (entry.isFile()) results.push(path);
    else throw new BootstrapCommandError("退避フォルダに通常ファイル以外が存在します。");
  }
  return results.sort();
}

/** 退避レポートがない場合だけ、パスではなく確認手順を伝えます。 */
export async function readBootstrapReport(output, reader = readFile) {
  let text;
  try {
    text = await reader(join(output, "report.json"), "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    throw new MissingBootstrapReportError("退避レポートが見つかりません。退避先と prepare の完了を確認してください。");
  }
  return JSON.parse(text);
}

/** CLI表示にはファイルパスやJSONの断片を渡さない。 */
async function readBootstrapReportForCli(output) {
  try {
    return await readBootstrapReport(output);
  } catch (error) {
    if (error instanceof MissingBootstrapReportError) throw error;
    throw new BootstrapCommandError(error instanceof SyntaxError
      ? "退避レポートのJSON形式が不正です。退避先と prepare の完了を確認してください。"
      : "退避レポートを読み取れません。退避先と読み取り権限を確認してください。");
  }
}

export async function assertBootstrapBackup(output, snapshot) {
  const report = await readBootstrapReportForCli(output);
  if (report["backup-digest"] !== snapshot.report["backup-digest"]) throw new BootstrapCommandError("退避後に基準公開版が変更されました。");
  const expected = { ...snapshot.files, "/_headers": snapshot.headers };
  const assets = join(output, "assets");
  const paths = await listFiles(assets);
  const valid = paths.length === Object.keys(expected).length && paths.every(path => Object.hasOwn(expected, path));
  if (!valid) throw new BootstrapCommandError("退避フォルダのファイル一覧が一致しません。");
  for (const path of paths) {
    if (await readFile(join(assets, path.slice(1)), "utf8") !== expected[path]) throw new BootstrapCommandError("退避したファイルが変更されています。");
  }
}

/** このCLIは検証・退避だけ。Cloudflareへの書き込みは実行しません。 */
export async function runBootstrapWorkerCli() {
  const [command, directory, rawRevision, confirmation] = process.argv.slice(2);
  if (!["prepare", "check", "verify"].includes(command)) throw new BootstrapCommandError("使用方法: node cloudflare-data/bootstrap-worker-cli.mjs prepare|check|verify <退避先> <旧revision> [LEGACY_WRITES_STOPPED]");
  const output = backupPath(directory);
  const revision = Number(rawRevision);
  if (!Number.isSafeInteger(revision) || revision < 1) throw new BootstrapCommandError("旧公開リビジョンを指定してください。");
  const config = { accountId: process.env.CLOUDFLARE_ACCOUNT_ID, apiToken: process.env.CLOUDFLARE_API_TOKEN };
  if (command === "verify") {
    const report = await readBootstrapReportForCli(output);
    if (report.revision !== revision) throw new BootstrapCommandError("退避レポートと指定リビジョンが一致しません。");
    console.log(JSON.stringify(await verifyBootstrapDeployment(config, report), null, 2));
    return;
  }
  if (command === "check" && confirmation !== CONFIRMATION) throw new BootstrapCommandError("旧書き込みを停止してから確認文字列を指定してください。");
  const snapshot = await collectBootstrapAssets(config, revision);
  if (command === "prepare") await writeBootstrapBackup(output, snapshot);
  else await assertBootstrapBackup(output, snapshot);
  console.log(JSON.stringify({ status: command === "prepare" ? "prepared" : "checked", revision, active: snapshot.report.active,
    "file-count": Object.keys(snapshot.files).length, "backup-digest": snapshot.report["backup-digest"] }, null, 2));
}
