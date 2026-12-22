import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await filesUnder(path));
    } else if (entry.isFile()) {
      files.push(path);
    } else {
      throw new Error("Webのビルド成果物には通常ファイルとディレクトリのみ使用できます。");
    }
  }
  return files;
}

const defaultPublicDirectory = fileURLToPath(new URL("../dist/public/", import.meta.url));
const defaultWorkspaceDirectory = fileURLToPath(new URL("../dist/workspace/", import.meta.url));

const forbiddenPublicTerms = [
  "選手マスター",
  "リーグと対戦順を作成",
  "大会を確定して公開データを更新",
  // 管理者の本人ロール照会は公開画面でも必要です。認可はFirestore Rulesが強制します。
  "workspace-site",
];

const syntheticServerOnlyValues = [
  "beyrate-fixture-no-browser-admin-keys",
  "beyrate-fixture-no-browser-code-signing",
  "beyrate-fixture-no-browser-cloudflare-token",
  "beyrate-fixture-no-browser-writer-password",
  "beyrate-fixture-no-browser-service-account",
  "beyrate-fixture-no-browser-cloudflare-cli-token",
  "beyrate-fixture-no-browser-writer-api-key",
  "beyrate-fixture-no-browser-writer-uid",
  "beyrate-fixture-no-browser-writer-email",
].map(value => Buffer.from(value, "utf8"));

export async function verifyBuildOutputs({
  publicDirectory = defaultPublicDirectory,
  workspaceDirectory = defaultWorkspaceDirectory,
} = {}) {
  const [publicFiles, workspaceFiles] = await Promise.all([filesUnder(publicDirectory), filesUnder(workspaceDirectory)]);

  if (!publicFiles.includes(join(publicDirectory, "index.html"))) {
    throw new Error("公開サイトのindex.htmlがありません。");
  }
  if (!workspaceFiles.includes(join(workspaceDirectory, "index.html"))) {
    throw new Error("運営用サイトのindex.htmlがありません。");
  }

  for (const [files, isPublic] of [[publicFiles, true], [workspaceFiles, false]]) {
    for (const filePath of files) {
      const bytes = await readFile(filePath);
      if (syntheticServerOnlyValues.some(value => bytes.includes(value))) {
        throw new Error("サーバー専用の合成設定値がWebのビルド成果物に含まれています。");
      }
      if (isPublic && /\.(?:html|js|css|json)$/.test(filePath)) {
        const content = bytes.toString("utf8");
        const forbiddenTerm = forbiddenPublicTerms.find(term => content.includes(term));
        if (forbiddenTerm) {
          throw new Error(`公開ビルドに運営用文字列が混入しています: ${forbiddenTerm}`);
        }
      }
    }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await verifyBuildOutputs();
  console.log("Build verification passed.");
}
