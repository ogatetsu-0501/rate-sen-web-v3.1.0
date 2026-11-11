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
  "control-users",
  "選手マスター",
  "リーグと対戦順を作成",
  "Firestoreへ全データ同期",
];

for (const filePath of publicFiles) {
  const content = await readFile(filePath, "utf8");
  // 公開サイトで自分の管理ロールを確認する最小限の照会だけを許可します。
  // 管理画面の実装やFirestore書込み権限を公開ソースへ持ち込むことは引き続き禁止です。
  const isRoleReadModule = filePath.endsWith(join("lib", "firebase", "personalData.ts"));
  const forbiddenTerm = forbiddenTerms.find((term) => {
    if (term === "control-users" && isRoleReadModule) {
      return false;
    }
    return content.includes(term);
  });
  if (forbiddenTerm) {
    throw new Error(`公開ソースに運営用要素が混入しています: ${forbiddenTerm}`);
  }
}

console.log("Source boundary verification passed.");
