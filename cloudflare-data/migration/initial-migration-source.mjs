import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

export const SOURCE_URL = "https://beyrate-prod-data.web.app/data/";
export const INDEX_PATH = "tournaments/index.json";
export const MASTER_PATHS = ["players.json", "parts.json", "rating-state.json", "statistics.json", "notices.json"];

/** 移行元の公開ファイルを読み取り、取得済みバックアップと厳密に照合します。 */
export async function assertMigrationSourceCurrent(publicDir, fetcher = fetch) {
  const readLocal = async path => JSON.parse((await readFile(join(publicDir, path), "utf8")).replace(/^\uFEFF/, ""));
  const readRemote = path => readOfficialPublicJson(path, fetcher);
  const index = await readLocal(INDEX_PATH);
  if (!Array.isArray(index.tournaments)) throw new Error("移行元の大会一覧が不正です。");
  const months = new Set(index.tournaments.map(entry => entry.month));
  const hasValidMonths = [...months].every(month => typeof month === "string" && /^\d{4}-\d{2}$/.test(month));
  if (!hasValidMonths) throw new Error("移行元の開催月が不正です。");
  const paths = [INDEX_PATH, ...MASTER_PATHS, ...Array.from(months, month => "tournaments/" + month + ".json")];

  // JSONのキー順や空白だけの違いは無視し、値や暗号文の変更は停止条件とします。
  const changed = [];
  for (const path of paths) {
    const local = path === INDEX_PATH ? index : await readLocal(path);
    const remote = await readRemote(path);
    if (!isDeepStrictEqual(local, remote)) changed.push(path);
  }
  // 読み取り途中で大会一覧が更新された場合も保存を止めます。
  const finalIndex = await readRemote(INDEX_PATH);
  if (!isDeepStrictEqual(index, finalIndex) && !changed.includes(INDEX_PATH)) changed.push(INDEX_PATH);
  if (changed.length) throw new Error("移行元が変更されています。再取得が必要です: " + changed.join(", "));
  return { "source-files-verified": paths.length };
}

/** 正式公開サイトの既知のJSONだけを取得します。 */
export async function readOfficialPublicJson(path, fetcher = fetch) {
  const valid = path === INDEX_PATH || MASTER_PATHS.includes(path) || /^tournaments\/\d{4}-\d{2}\.json$/.test(path);
  if (!valid) throw new Error("正式版JSONの取得パスが不正です。");
  // キャッシュ済み応答の再利用を避け、別ホストへの転送を禁止します。
  const url = new URL(path, SOURCE_URL);
  url.searchParams.set("migration-check", crypto.randomUUID());
  const response = await fetcher(url.href, {
    method: "GET", cache: "no-store", redirect: "error",
    headers: { "cache-control": "no-cache" },
  });
  if (!response.ok) throw new Error("移行元JSONの取得失敗: " + path + " (HTTP " + response.status + ")");
  return response.json();
}
