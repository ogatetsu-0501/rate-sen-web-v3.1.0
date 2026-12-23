import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = fileURLToPath(new URL("../", import.meta.url));
const allowed = [
  ".dependency-cruiser.cjs", ".env.example", ".firebaserc.example", ".gitattributes",
  ".github", ".gitignore", ".prettierignore", ".prettierrc.json",
  "CHANGELOG.md", "README.md", "THIRD-PARTY-NOTICES.md", "apps", "cloudflare-data", "docs",
  "eslint.config.mjs", "firebase.json", "firestore.indexes.json", "firestore.rules", "knip.json",
  "package-lock.json", "package.json", "packages", "scripts", "tests", "tsconfig.json",
  "vite.public.config.ts", "vite.workspace.config.ts", "vitest.config.ts", "vitest.rules.config.ts",
];
const samplePaths = new Set([".env.example", ".firebaserc.example"]);
const badDirectory = /^(?:node_modules|dist|coverage|quality-reports|print-fixtures|\.git|\.firebase|\.wrangler|backups?|private-data|credentials?|secrets?)$/i;
const badBasename = /^(?:\.env(?:\.|$)|\.dev\.vars(?:\.|$)|\.firebaserc$|(?:credentials?|service[-_]?account|private[-_]?data|secrets?)(?:[._-].*)?\.json$|.*\.(?:pem|key|pfx|p12|log|zip)$)/i;

export function assertDistributableTree(entries) {
  if (!entries.length) throw new Error("配布できる追跡ファイルがありません。");
  for (const { mode, path } of entries) {
    if (!["100644", "100755"].includes(mode)) throw new Error("配布対象は通常ファイルのみです。");
    const parts = path.split("/");
    const basename = parts.at(-1);
    if (!allowed.includes(parts[0]) || path.includes("\\") ||
        parts.some(part => !part || part === "." || part === "..") ||
        parts.slice(0, -1).some(part => badDirectory.test(part)) ||
        (!samplePaths.has(path) && badBasename.test(basename))) {
      throw new Error("配布元の追跡ファイルに対象外の種類が含まれています。");
    }
  }
}

const settings = { cwd: root, maxBuffer: 32 * 1024 * 1024 };
export async function buildSourceZip(destination) {
  if (!/\.zip$/i.test(destination)) throw new Error("新規 .zip ファイルの保存先を指定してください。");
  const { stdout: sha } = await run("git", ["rev-parse", "--verify", "HEAD"], settings);
  const head = sha.trim();
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(head)) throw new Error("HEADを特定できません。");
  const { stdout: listing } = await run("git", ["ls-tree", "-r", "-z", head, "--", ...allowed], settings);
  const entries = listing.split("\0").filter(Boolean).map(line => {
    const match = line.match(/^([0-7]+) [a-z]+ [0-9a-f]+\t([\s\S]+)$/);
    if (!match) throw new Error("配布元の一覧を読み取れませんでした。");
    return { mode: match[1], path: match[2] };
  });
  assertDistributableTree(entries);
  const { stdout: archive } = await run("git", [
    "archive", "--format=zip", "--prefix=beyrate-source/", head, "--", ...allowed,
  ], { ...settings, encoding: "buffer" });
  if (!Buffer.isBuffer(archive) || archive.subarray(0, 2).toString() !== "PK") throw new Error("ZIPを生成できませんでした。");
  await writeFile(resolve(destination), archive, { flag: "wx" });
  return { head, files: entries.length };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const destination = process.argv[2];
  if (!destination || process.argv.length !== 3) throw new Error("Usage: node scripts/build-source-zip.mjs <new-source.zip>");
  const { head, files } = await buildSourceZip(destination);
  console.log("Source ZIP completed:", head, files + " tracked source files checked.");
}
