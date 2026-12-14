const LOWERCASE_SHA256_HEX = /^[a-f0-9]{64}$/;

/** 値の形式だけを判定します。ハッシュの計算や署名の検証は行いません。 */
export function hasCanonicalSha256Hex(value) {
  return LOWERCASE_SHA256_HEX.test(value);
}
