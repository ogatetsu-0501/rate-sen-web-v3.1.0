import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

// 既存の公開サイトが利用する固定JSONです。詳細対戦のR2データは含めません。
const DEFAULT_SOURCE = "https://beyrate-prod-data.web.app";
const STATIC_PATHS = [
  "/data/players.json",
  "/data/parts.json",
  "/data/rating-state.json",
  "/data/tournaments/index.json",
  "/data/notices.json",
  "/data/statistics.json",
];
const MONTH_PATTERN = /^\d{4}-(?:0[1-9]|1[0-2])$/;

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * 公開JSONを暗号化領域も含めて元バイト列のまま保存します。
 * 出力先が既に存在する場合は絶対に上書きしません。
 */
export async function snapshotPublicStaticData({
  outputDir,
  sourceUrl = DEFAULT_SOURCE,
  fetcher = fetch,
}) {
  if (!outputDir) {
    throw new Error("新しいバックアップ先を --output で指定してください。");
  }
  const source = new URL(sourceUrl);
  const canUseHttpForTest = source.hostname === "localhost" || source.hostname === "127.0.0.1";
  if (source.protocol !== "https:" && !canUseHttpForTest) {
    throw new Error("公開元はHTTPSで指定してください。");
  }

  // 出力先を最初に確保し、既存バックアップがあれば即停止します。
  await mkdir(dirname(outputDir), { recursive: true });
  await mkdir(outputDir);

  const files = new Map();
  async function downloadJson(path) {
    const response = await fetcher(new URL(path, source), {
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) {
      throw new Error("公開ファイルを取得できません: " + path + " (HTTP " + response.status + ")");
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    let data;
    try {
      data = JSON.parse(bytes.toString("utf8"));
    } catch {
      throw new Error("JSON形式が不正です: " + path);
    }
    files.set(path, { bytes, data });
    return data;
  }

  // 大会一覧を先に取得して、開催月を漏れなく特定します。
  const indexPath = "/data/tournaments/index.json";
  const index = await downloadJson(indexPath);
  if (index?.version !== 1 || !Array.isArray(index.tournaments)) {
    throw new Error("大会一覧の形式が不正です。");
  }
  const months = [...new Set(index.tournaments.map((entry) => entry?.month))].sort();
  const hasValidMonths = months.every((month) =>
    typeof month === "string" && MONTH_PATTERN.test(month));
  if (!hasValidMonths) {
    throw new Error("大会一覧に不正な開催月があります。");
  }

  // 固定ファイルと開催月ごとのファイルを取得します。
  const paths = STATIC_PATHS.filter((path) => path !== indexPath);
  for (const month of months) {
    paths.push("/data/tournaments/" + month + ".json");
  }
  for (const path of paths) {
    await downloadJson(path);
  }

  // 大会一覧にある大会と暗号化領域が月別JSONに存在するか確認します。
  for (const entry of index.tournaments) {
    const hasValidId = typeof entry?.["tournament-id"] === "string"
      && !!entry["tournament-id"];
    if (!hasValidId || !MONTH_PATTERN.test(entry.month)) {
      throw new Error("大会一覧に不正な大会IDまたは開催月があります。");
    }
    const path = "/data/tournaments/" + entry.month + ".json";
    const monthly = files.get(path)?.data;
    const hasTournament = monthly?.month === entry.month
      && !!monthly.tournaments?.[entry["tournament-id"]]
      && !!monthly["private-data"];
    if (!hasTournament) {
      throw new Error("月別JSONの大会または暗号化領域が欠落しています: " + path);
    }
  }

  // 大会一覧が取得途中で更新されていないことを確認します。
  const originalHash = sha256(files.get(indexPath).bytes);
  const lastResponse = await fetcher(new URL(indexPath, source), {
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
  });
  if (!lastResponse.ok) {
    throw new Error("大会一覧の再取得に失敗しました。");
  }
  const lastHash = sha256(Buffer.from(await lastResponse.arrayBuffer()));
  if (originalHash !== lastHash) {
    throw new Error("取得中に大会一覧が更新されました。別のフォルダーで再実行してください。");
  }

  // 元バイト列をバックアップし、各ファイルのSHA-256を記録します。
  const entries = [];
  const orderedFiles = [...files.entries()].sort(([left], [right]) =>
    left.localeCompare(right));
  for (const [path, file] of orderedFiles) {
    const destination = join(outputDir, path.slice(1));
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, file.bytes, { flag: "wx" });
    entries.push({ path, bytes: file.bytes.length, sha256: sha256(file.bytes) });
  }

  // 最後に完了マニフェストを書き、途中失敗と区別できるようにします。
  const manifest = {
    "schema-version": 1,
    "source-url": source.origin,
    "created-at": new Date().toISOString(),
    "tournament-count": index.tournaments.length,
    months,
    "file-count": entries.length,
    files: entries,
  };
  await writeFile(
    join(outputDir, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    { flag: "wx" },
  );
  return manifest;
}

/** バックアップとR2から書き出した同名JSONを、書き込みなしで照合します。 */
export async function compareStaticDirectories({ snapshotDir, targetDir }) {
  const manifest = JSON.parse(await readFile(join(snapshotDir, "manifest.json"), "utf8"));
  if (manifest["schema-version"] !== 1 || !Array.isArray(manifest.files)) {
    throw new Error("バックアップのマニフェストが不正です。");
  }
  const results = [];
  for (const entry of manifest.files) {
    // マニフェスト内の不正な相対パスを拒否します。
    const isSafePath = typeof entry.path === "string"
      && /^\/data\/[a-z0-9./-]+\.json$/.test(entry.path)
      && !entry.path.includes("..");
    if (!isSafePath) {
      throw new Error("マニフェストのパスが不正です。");
    }
    const relative = entry.path.slice(1);
    const original = await readFile(join(snapshotDir, relative));
    if (sha256(original) !== entry.sha256) {
      throw new Error("バックアップ自身のSHA-256が一致しません: " + entry.path);
    }
    let target;
    try {
      target = await readFile(join(targetDir, relative));
    } catch (error) {
      if (error?.code !== "ENOENT") {
        throw error;
      }
      results.push({ path: entry.path, status: "missing" });
      continue;
    }
    const isSame = sha256(target) === entry.sha256;
    results.push({ path: entry.path, status: isSame ? "matched" : "different" });
  }
  return results;
}

function hasUnexpectedFlag(flags, allowedFlags) {
  for (const key of flags.keys()) {
    if (!allowedFlags.includes(key)) return true;
  }
  return false;
}

// 誤操作を防止するため、読み取り用途の2コマンドのみを提供します。
async function main(args) {
  const [command, ...options] = args;
  const flags = new Map();
  for (let index = 0; index < options.length; index += 2) {
    const key = options[index];
    const value = options[index + 1];
    if (!key?.startsWith("--") || !value || value.startsWith("--") || flags.has(key)) {
      throw new Error("オプションを --option value 形式で重複なく指定してください。");
    }
    flags.set(key, value);
  }
  if (command === "snapshot") {
    if (hasUnexpectedFlag(flags, ["--output", "--source"])) {
      throw new Error("snapshot は --output と --source だけ指定できます。");
    }
    const result = await snapshotPublicStaticData({
      outputDir: flags.get("--output"),
      sourceUrl: flags.get("--source") ?? DEFAULT_SOURCE,
    });
    console.log("取得成功: " + result["file-count"] + "ファイル / "
      + result["tournament-count"] + "大会 / " + result.months.length + "か月");
    console.log("Firebase・R2・Firestoreへの書き込みはありません。");
    return;
  }
  if (command === "compare") {
    if (hasUnexpectedFlag(flags, ["--snapshot", "--target"])) {
      throw new Error("compare は --snapshot と --target だけ指定できます。");
    }
    const snapshotDir = flags.get("--snapshot");
    const targetDir = flags.get("--target");
    if (!snapshotDir || !targetDir) {
      throw new Error("compareには --snapshot と --target が必須です。");
    }
    const results = await compareStaticDirectories({ snapshotDir, targetDir });
    for (const item of results) {
      console.log(item.status + ": " + item.path);
    }
    const differences = results.filter((item) => item.status !== "matched");
    console.log("一致 " + (results.length - differences.length)
      + "/" + results.length + "、不足・差異 " + differences.length);
    if (!!differences.length) {
      process.exitCode = 2;
    }
    return;
  }
  throw new Error("使用方法: snapshot --output <新規フォルダー> | compare --snapshot <フォルダー> --target <R2書き出しフォルダー>");
}

const isMainModule = !!process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMainModule) {
  await main(process.argv.slice(2));
}
