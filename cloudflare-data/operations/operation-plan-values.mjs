// 運用計画で使う名前は維持し、IDとダイジェストの形式だけを共有します。
export { hasStandardUuid as hasOperationUuid } from "../../packages/shared/src/uuid-format.mjs";
// 既存の運用計画の名前を保ち、カタログと同じ形式条件を参照します。
export { hasCanonicalSha256Hex as hasOperationDigest } from "../../packages/shared/src/sha256-hex-format.mjs";
