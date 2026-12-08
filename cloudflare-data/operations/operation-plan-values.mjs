const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const HEX_DIGEST = /^[a-f0-9]{64}$/;

/** 署名や照合の前段で扱う識別子の形式だけを確認します。 */
export function hasOperationUuid(value) {
  return UUID.test(value);
}

export function hasOperationDigest(value) {
  return HEX_DIGEST.test(value);
}
