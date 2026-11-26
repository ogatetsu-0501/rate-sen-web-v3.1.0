import type { PartsData, PartCategory, PartEntry } from "@shared/types";

/** 純粋追加か確認し、既存パーツの変更を黙って無視しないようにします。 */
export function collectPartAdditions(previous: PartsData, draft: PartsData): Pick<PartEntry, "type-id" | "name">[] {
  const oldCategories = new Map(previous.categories.map(category => [category["type-id"], category]));
  const oldParts = new Map(previous.parts.map(part => [part["part-id"], part]));
  const nextCategories = new Map(draft.categories.map(category => [category["type-id"], category]));
  const nextParts = new Map(draft.parts.map(part => [part["part-id"], part]));
  const categoryKey = (category: PartCategory) => JSON.stringify([category["type-id"], category.name, category["sort-order"], category.enabled]);
  const partKey = (part: PartEntry) => JSON.stringify([part["part-id"], part["type-id"], part["part-name-id"], part.name, part.enabled]);
  const hasSameCategories = oldCategories.size === nextCategories.size
    && nextCategories.size === draft.categories.length
    && [...oldCategories].every(([id, category]) => {
      const next = nextCategories.get(id);
      return !!next && categoryKey(category) === categoryKey(next);
    });
  const hasSameExistingParts = nextParts.size === draft.parts.length
    && [...oldParts].every(([id, part]) => {
      const next = nextParts.get(id);
      return !!next && partKey(part) === partKey(next);
    });
  if (!hasSameCategories || !hasSameExistingParts) throw new Error("既存種類・パーツの変更は独立追加では公開できません。");
  const additions = draft.parts.filter(part => !oldParts.has(part["part-id"]));
  const validAdditions = !!additions.length && additions.length <= 100
    && additions.every(part => oldCategories.has(part["type-id"]) && !!part.enabled && !!part.name.trim());
  if (!validAdditions) throw new Error("公開可能な追加パーツを確認してください。");
  // 採番はサーバーの確定値を使用し、端末の仮IDを送信しません。
  return additions.map(part => ({ "type-id": part["type-id"], name: part.name.trim() }));
}
