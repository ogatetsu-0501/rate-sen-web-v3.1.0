import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { validateSeason, validateSnapshots, validateBattle } from "./stage-r2-migration.mjs";

// Pagesで配信するファイル名を固定し、マニフェストから任意のパスを書き込ませないようにします。
const TARGETS = [
  { option: "--season", key: "data/seasons/legacy.json" },
  { option: "--snapshots", key: "data/seasons/legacy-rating-snapshots.json" },
  { option: "--battle", key: "data/battle-analysis/batches.v2.json" },
];

// Pagesから別オリジンのBEYRateがJSONを読めるようにします。
// 初期移行中は古いJSONがキャッシュされないよう、no-storeにしています。
const HEADERS = `/data/*
  Access-Control-Allow-Origin: *
  Cache-Control: no-store
  X-Content-Type-Options: nosniff
`;

/** Pagesに公開する3ファイルを、ローカルの検証済みマニフェストと照合します。 */
export async function validatePagesData(manifestPath, sourcePaths) {
  const manifest = JSON.parse(await readFile(resolve(manifestPath), "utf8"));
  const keys = TARGETS.map((target) => target.key).sort();
  const listedKeys = Object.keys(manifest?.files ?? {}).sort();
  const isValidated = manifest?.version === 1 && manifest?.status === "validated";
  const hasExpectedFiles = JSON.stringify(keys) === JSON.stringify(listedKeys);
  if (!isValidated || !hasExpectedFiles) {
    throw new Error("移行マニフェストが未検証、または対象3ファイルが一致しません。");
  }

  const files = [];
  for (const target of TARGETS) {
    const sourcePath = sourcePaths[target.option];
    if (!sourcePath) {
      throw new Error("入力ファイルが指定されていません: " + target.option);
    }
    const bytes = await readFile(resolve(sourcePath));
    const digest = createHash("sha256").update(bytes).digest("hex");
    const expected = manifest.files[target.key];
    const isMatched = digest === expected?.sha256 && bytes.length === expected?.bytes;
    if (!isMatched) {
      throw new Error("マニフェストと一致しないため公開を中止します: " + target.key);
    }
    files.push({ key: target.key, bytes, json: JSON.parse(bytes.toString("utf8")) });
  }

  // ファイル単体のハッシュだけでなく、大会IDと暗号化データの構造も再検査します。
  const tournamentIds = validateSeason(files[0].json);
  validateSnapshots(files[1].json, tournamentIds);
  validateBattle(files[2].json);
  return files;
}

/** 書き込み前にすべて検証し、既存の出力ディレクトリは上書きしません。 */
export async function preparePagesData({ manifestPath, sourcePaths, outputDir }) {
  const files = await validatePagesData(manifestPath, sourcePaths);
  const destination = resolve(outputDir);
  await mkdir(dirname(destination), { recursive: true });
  await mkdir(destination);
  try {
    for (const file of files) {
      const outputPath = join(destination, ...file.key.split("/"));
      await mkdir(dirname(outputPath), { recursive: true });
      await writeFile(outputPath, file.bytes);
    }
    await writeFile(join(destination, "_headers"), HEADERS);
  } catch (error) {
    // 作成途中で失敗した場合は不完全な配信用ディレクトリを残しません。
    await rm(destination, { recursive: true, force: true });
    throw error;
  }
  return { outputDir: destination, fileCount: files.length };
}

/** PowerShellから実行できるCLI。意図しない引数はエラーにします。 */
function parseArgs(args) {
  const options = {};
  const allowed = new Set(["--manifest", "--season", "--snapshots", "--battle", "--out"]);
  for (let index = 0; index < args.length; index += 2) {
    const option = args[index];
    const value = args[index + 1];
    if (!allowed.has(option) || !value || value.startsWith("--") || options[option]) {
      throw new Error("引数が不正です: " + option);
    }
    options[option] = value;
  }
  if (!options["--manifest"] || !options["--out"]) {
    throw new Error("--manifest と --out は必須です。");
  }
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const options = parseArgs(process.argv.slice(2));
  const result = await preparePagesData({
    manifestPath: options["--manifest"],
    outputDir: options["--out"],
    sourcePaths: options,
  });
  console.log("Pages配信ファイルの作成・検証成功: " + result.fileCount + "件");
  console.log("出力先: " + result.outputDir);
  console.log("DRY STAGE: R2・Pages・Firebaseは変更していません。");
}
