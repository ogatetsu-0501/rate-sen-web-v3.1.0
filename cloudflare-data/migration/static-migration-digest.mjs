import { sha256Hex } from "../../packages/shared/src/sha256-hex.mjs";
// 暗号化IVの乱数やオブジェクトのキー順に依存しない移行元照合値を作ります。
function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

export async function migrationDigest(value) {
  const bytes = new TextEncoder().encode(canonicalJson(value));
  return sha256Hex(bytes);
}
