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
      continue;
    }
    files.push(path);
  }
  return files;
}

const publicSource = fileURLToPath(new URL("../apps/public-web/src/", import.meta.url));
const publicFiles = await filesUnder(publicSource);
const forbiddenTerms = [
  "@workspace/",
  // 管理者の本人ロール照会は公開画面でも必要です。認可はFirestore Rulesが強制します。
  "選手マスター",
  "リーグと対戦順を作成",
  "Firestoreへ全データ同期",
];

for (const filePath of publicFiles) {
  const content = await readFile(filePath, "utf8");
  const forbiddenTerm = forbiddenTerms.find((term) => content.includes(term));
  if (forbiddenTerm) {
    throw new Error(`公開ソースに運営用要素が混入しています: ${forbiddenTerm}`);
  }
}

console.log("Source boundary verification passed.");
