import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** CLIをモジュールとして読み込んだ場合は、引数・入力・副作用へ進みません。 */
export async function runCliMain(moduleUrl, main, onError, argv = process.argv) {
  if (!argv[1] || moduleUrl !== pathToFileURL(resolve(argv[1])).href) return;
  try {
    await main(argv.slice(2));
  } catch (error) {
    onError(error);
  }
}

/** 既存の2スペースJSON形式で出力し、通常はstdout、診断先は各CLIが指定します。 */
export function printCliJson(result, write = console.log) {
  write(JSON.stringify(result, null, 2));
}

/** 照合・退避CLIの公開版読取。認証ヘッダーや転送は使わず、応答判定は呼出元に残します。 */
export function fetchCliPublicDocument(origin, pathname, fetcher = fetch) {
  return fetcher(origin + pathname, { method: "GET", cache: "no-store", redirect: "error" });
}
