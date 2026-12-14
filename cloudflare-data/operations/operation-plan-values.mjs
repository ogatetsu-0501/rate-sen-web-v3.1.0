const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

/** 署名や照合の前段で扱う識別子の形式だけを確認します。 */
export function hasOperationUuid(value) {
  return UUID.test(value);
}

// 既存の運用計画の名前を保ち、カタログと同じ形式条件を参照します。
export { hasCanonicalSha256Hex as hasOperationDigest } from "../../packages/shared/src/sha256-hex-format.mjs";
