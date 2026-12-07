import { PublicationRequestError } from "../publication/publication-errors.mjs";

export const AUTH_REGISTRY_PATH = "system-config/player-auth-registry";
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
// 1MiBのFirestore文書上限に達する前に停止します。
const MAX_IDS = 4000;

/** 初回移行時は全認証原本を登録済みとして記録します。 */
export function createPlayerAuthRegistry(records) {
  return { "player-ids": records.map(record => record["management-id"]).sort(), "last-added-id": "" };
}

export function validatePlayerAuthRegistry(registry) {
  const ids = registry?.["player-ids"];
  const last = registry?.["last-added-id"];
  const valid = !!registry && Object.keys(registry).length === 2 && Array.isArray(ids)
    && ids.length <= MAX_IDS && ids.every(id => typeof id === "string" && ID.test(id))
    && new Set(ids).size === ids.length && typeof last === "string" && (!last || ids.includes(last));
  if (!valid) throw new PublicationRequestError("認証原本の登録一覧が不正です。", 409);
  return new Set(ids);
}

/** 既存認証原本の欠落・登録外原本を一括検出します。 */
export function assertRegistryRecords(registry, records) {
  const ids = validatePlayerAuthRegistry(registry);
  const actual = new Set(records.map(record => record["management-id"]));
  if (actual.size !== records.length || ids.size !== actual.size || [...ids].some(id => !actual.has(id))) {
    throw new PublicationRequestError("認証原本の登録一覧と実データが一致しません。", 409);
  }
}

/** 登録済みIDは再発行せず、新規IDだけを末尾に追加します。 */
export function appendPlayerAuthRegistry(registry, id) {
  const ids = validatePlayerAuthRegistry(registry);
  if (!ID.test(id) || ids.has(id) || ids.size >= MAX_IDS) throw new PublicationRequestError("認証原本を新規登録できません。", 409);
  return { "player-ids": registry["player-ids"].concat(id), "last-added-id": id };
}
