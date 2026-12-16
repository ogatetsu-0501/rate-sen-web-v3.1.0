import { readsConnectionKey } from "./check-workspace-connection.mjs";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, basename } from "node:path";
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

// 旧R2クライアントは移行用テストと既存ソース保存に限定し、通常画面への再接続を禁止します。
const workspaceSource = fileURLToPath(new URL("../apps/workspace-web/src/", import.meta.url));
const workspaceFiles = await filesUnder(workspaceSource);
const connectionFile = join(workspaceSource, "lib", "workspaceConnection.ts");
const legacyEndpoints = /\/api\/preview\/(?:snapshots|publications|tournament-proposals|rating-history|battle-analysis\/batches|static-migration\/(?:dry-run|apply))(?=[/"'`?\s]|$)/;
// 通常Workerが410を返す旧レート移行だけを拒否し、運用中の照合APIは許可します。
const retiredRatingSchema = /\/api\/preview\/static\/rating-schema(?=["'`?#\s]|$)/;
for (const filePath of publicFiles.concat(workspaceFiles)) {
  const isSource = /\.tsx?$/.test(filePath);
  const isTest = /(?:^|[\\/])test(?:[\\/]|$)/.test(filePath) || /\.test\.tsx?$/.test(filePath);
  if (!isSource || isTest) continue;
  const content = await readFile(filePath, "utf8");
  if (filePath.startsWith(workspaceSource) && filePath !== connectionFile && readsConnectionKey(filePath, content)) {
    throw new Error("管理画面の接続設定は workspaceConnection.ts 経由で参照してください: " + basename(filePath));
  }
  if (retiredRatingSchema.test(content)) {
    throw new Error("通常画面から旧レート移行 APIが参照されています: " + basename(filePath));
  }
  if (content.includes("cloudflarePreviewPublisher") || legacyEndpoints.test(content)) {
    throw new Error("通常画面から旧R2 APIが参照されています: " + basename(filePath));
  }
}

console.log("Source boundary verification passed.");
