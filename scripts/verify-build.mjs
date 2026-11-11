import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

async function filesUnder(directory) {
  const entries = await readdir(directory);
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry);
    const info = await stat(path);
    if (info.isDirectory()) {
      files.push(...await filesUnder(path));
    } else {
      files.push(path);
    }
  }
  return files;
}

const publicDirectory = fileURLToPath(new URL("../dist/public/", import.meta.url));
const workspaceDirectory = fileURLToPath(new URL("../dist/workspace/", import.meta.url));
const publicFiles = await filesUnder(publicDirectory);
const workspaceFiles = await filesUnder(workspaceDirectory);

if (!publicFiles.some((path) => path.endsWith("index.html"))) {
  throw new Error("公開サイトのindex.htmlがありません。");
}
if (!workspaceFiles.some((path) => path.endsWith("index.html"))) {
  throw new Error("運営用サイトのindex.htmlがありません。");
}

const forbiddenPublicTerms = [
  "選手マスター",
  "リーグと対戦順を作成",
  "大会を確定して公開データを更新",
  // 管理者の本人ロール照会は公開画面でも必要です。認可はFirestore Rulesが強制します。
  "workspace-site",
];
for (const filePath of publicFiles) {
  const isTextFile = /\.(html|js|css|json)$/.test(filePath);
  if (!isTextFile) {
    continue;
  }
  const content = await readFile(filePath, "utf8");
  const forbiddenTerm = forbiddenPublicTerms.find((term) => content.includes(term));
  if (forbiddenTerm) {
    throw new Error(`公開ビルドに運営用文字列が混入しています: ${forbiddenTerm}`);
  }
}

console.log("Build verification passed.");
