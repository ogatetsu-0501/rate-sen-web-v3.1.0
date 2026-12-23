import { MAX_PART_ADDITIONS_PER_PUBLICATION, MAX_PUBLISHED_PART_NAME_LENGTH } from "../../packages/shared/src/part-addition-limit.mjs";
import { PublicationRequestError } from "../publication/publication-errors.mjs";

const TYPE_ID = /^[a-zA-Z0-9_-]{1,32}$/;
const NAME_ID = /^\d{4,10}$/;
export { MAX_PART_ADDITIONS_PER_PUBLICATION as MAX_ADDITIONS };

/** 既存種類への追加だけを受け付けます。IDは現在の採番状態からサーバーで確定します。 */
export function appendParts(previous, additions) {
  if (!Array.isArray(additions) || !additions.length || additions.length > MAX_PART_ADDITIONS_PER_PUBLICATION) {
    throw new PublicationRequestError("追加パーツが不正です。");
  }
  if (!Array.isArray(previous?.categories) || !Array.isArray(previous?.parts)) {
    throw new PublicationRequestError("確定パーツマスターが不正です。", 503);
  }
  const categories = new Map(previous.categories.map(category => [category["type-id"], { ...category }]));
  const parts = previous.parts.slice();
  const ids = new Set(parts.map(part => part["part-id"]));
  const names = new Set(parts.map(part => JSON.stringify([part["type-id"], part.name])));
  const partsByType = new Map();
  parts.forEach(part => {
    const typeId = part["type-id"];
    const existing = partsByType.get(typeId);
    if (existing) existing.push(part);
    else partsByType.set(typeId, [part]);
  });
  const largestByType = new Map();
  const newIds = new Set();
  for (const addition of additions) {
    const typeId = addition?.["type-id"];
    const name = typeof addition?.name === "string" ? addition.name.trim() : "";
    const hasFields = !!addition && typeof addition === "object" && !Array.isArray(addition)
      && Object.keys(addition).length === 2 && Object.hasOwn(addition, "type-id") && Object.hasOwn(addition, "name");
    const category = categories.get(typeId);
    const nameKey = JSON.stringify([typeId, name]);
    const isValid = hasFields && typeof typeId === "string" && TYPE_ID.test(typeId)
      && !!category && !!name && name.length <= MAX_PUBLISHED_PART_NAME_LENGTH && !names.has(nameKey);
    if (!isValid) throw new PublicationRequestError("既存種類または新規パーツ名を確認してください。");

    // 削除済みIDを再利用しないよう、採番カウンターと既存最大値の両方を使用します。
    let largest = largestByType.get(typeId);
    if (largest === undefined) {
      largest = 0;
      // 追加対象の種類だけを検証し、他の種類の旧データには触れません。
      for (const part of partsByType.get(typeId) ?? []) {
        const number = Number(part["part-name-id"]);
        if (!NAME_ID.test(part["part-name-id"]) || !Number.isSafeInteger(number)) {
          throw new PublicationRequestError("確定パーツIDが不正です。", 503);
        }
        largest = Math.max(largest, number);
      }
    }
    const counter = category["next-part-number"] ?? 1;
    const next = Math.max(counter, largest + 1);
    if (!Number.isSafeInteger(counter) || counter < 1 || !Number.isSafeInteger(next) || next >= 10 ** 10) {
      throw new PublicationRequestError("パーツ採番状態が不正です。", 503);
    }
    const nameId = String(next).padStart(4, "0");
    const partId = typeId + "-" + nameId;
    if (ids.has(partId)) throw new PublicationRequestError("パーツIDが重複しています。", 409);
    category["next-part-number"] = next + 1;
    largestByType.set(typeId, next);
    parts.push({ "part-id": partId, "type-id": typeId, "part-name-id": nameId, name, enabled: true });
    ids.add(partId);
    names.add(nameKey);
    newIds.add(partId);
  }
  return { categories: [...categories.values()], parts, newIds };
}

