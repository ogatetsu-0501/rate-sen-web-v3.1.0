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

/** stdoutの既存JSON形式を維持します。エラー表示は各CLIが管理します。 */
export function printCliJson(result, write = console.log) {
  write(JSON.stringify(result, null, 2));
}
