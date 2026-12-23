import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "vite";

const databasePath = /\/node_modules\/(?:@firebase\/firestore(?:-compat)?|firebase\/firestore)(?:\/|$)/;
const analyticsPath = /\/node_modules\/(?:@firebase\/analytics(?:-compat)?|firebase\/analytics)(?:\/|$)/;

/** 公開入口から静的importだけを辿る。画面遷移などで読み込む動的チャンクは含めない。 */
export function inspectPublicStartup(output) {
  const chunks = new Map(output.filter((item) => item.type === "chunk").map(item => [item.fileName, item]));
  const entries = [...chunks.values()].filter((chunk) => chunk.isEntry);
  if (!entries.length) throw new Error("公開JavaScriptの入口が見つかりません。");

  const initial = new Set();
  const pending = entries.map(chunk => chunk.fileName);
  while (pending.length) {
    const name = pending.pop();
    if (initial.has(name)) continue;
    const chunk = chunks.get(name);
    if (!chunk) throw new Error(`静的参照先のJavaScriptが見つかりません: ${name}`);
    initial.add(name);
    pending.push(...chunk.imports);
  }

  const report = { chunks: initial.size, bytes: 0, gzipBytes: 0, firestoreInEntry: false, analyticsInEntry: false };
  for (const name of initial) {
    const { code, modules } = chunks.get(name);
    report.bytes += Buffer.byteLength(code);
    report.gzipBytes += gzipSync(code, { level: 9 }).byteLength;
    for (const id of Object.keys(modules)) {
      const normalized = id.replaceAll("\\", "/");
      if (databasePath.test(normalized)) report.firestoreInEntry = true;
      if (analyticsPath.test(normalized)) report.analyticsInEntry = true;
    }
  }
  return report;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  // 既存の配信用distには書き込まず、バンドル結果だけを調べる。
  const result = await build({
    configFile: fileURLToPath(new URL("../vite.public.config.ts", import.meta.url)),
    logLevel: "error",
    build: { write: false, emptyOutDir: false },
  });
  const output = (Array.isArray(result) ? result : [result]).flatMap(item => item.output ?? []);
  const report = inspectPublicStartup(output);
  console.log(JSON.stringify(report));
  if (report.firestoreInEntry || report.analyticsInEntry) {
    throw new Error("必要なときだけ読み込むSDKが公開の静的入口に含まれています。");
  }
}
