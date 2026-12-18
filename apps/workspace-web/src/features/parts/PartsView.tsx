import { formErrorMessage } from "@shared/formErrorMessage";
import { WorkspaceFormError } from "@workspace/components/WorkspaceFormError";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { PartCategory, PartEntry, PartsData } from "@shared/types";
import { nextPartNameId, validatePartRegistration } from "@core/parts";

interface PartsViewProps {
  partsData: PartsData;
  isDirty: boolean;
  isBusy: boolean;
  usedPartIds: Set<string>;
  onSaveDraft: (partsData: PartsData, shouldPublish?: boolean) => void | Promise<void>;
  integrated?: boolean;
}

const NEW_CATEGORY_VALUE = "__new__";

/** パーツ種類・パーツ名を静的parts.jsonの下書きとして編集します。 */
export function PartsView({
  partsData,
  isDirty,
  isBusy,
  usedPartIds,
  onSaveDraft,
  integrated = false,
}: PartsViewProps) {
  const [draft, setDraft] = useState(partsData);
  const [selectedTypeId, setSelectedTypeId] = useState(partsData.categories.at(0)?.["type-id"] ?? NEW_CATEGORY_VALUE);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newTypeId, setNewTypeId] = useState("");
  const [partName, setPartName] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setDraft(partsData);
  }, [partsData]);

  const sortedCategories = useMemo(() => {
    return [...draft.categories].sort((left, right) => left["sort-order"] - right["sort-order"]);
  }, [draft.categories]);
  const sortedPartsByType = useMemo(() => {
    const partsByType = new Map<string, PartEntry[]>(
      sortedCategories.map((category) => [category["type-id"], []]),
    );
    for (const part of draft.parts) {
      partsByType.get(part["type-id"])?.push(part);
    }
    for (const parts of partsByType.values()) {
      parts.sort((left, right) => left["part-name-id"].localeCompare(right["part-name-id"]));
    }
    return partsByType;
  }, [draft.parts, sortedCategories]);
  const suggestedParts = useMemo(() => {
    if (selectedTypeId === NEW_CATEGORY_VALUE) {
      return [];
    }
    return draft.parts
      .filter((part) => part["type-id"] === selectedTypeId)
      .sort((left, right) => left.name.localeCompare(right.name, "ja"));
  }, [draft.parts, selectedTypeId]);

  function addPart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) return;
    setError("");
    try {
      const isNewCategory = selectedTypeId === NEW_CATEGORY_VALUE;
      const category = isNewCategory
        ? null
        : draft.categories.find((candidate) => candidate["type-id"] === selectedTypeId) ?? null;
      const categoryName = isNewCategory ? newCategoryName.trim() : category?.name ?? "";
      const typeId = isNewCategory ? newTypeId.trim() : category?.["type-id"] ?? "";
      validatePartRegistration(draft.categories, draft.parts, categoryName, typeId, partName);

      const partNameId = nextPartNameId(draft.categories, draft.parts, typeId);
      const nextPart: PartEntry = {
        "part-id": `${typeId}-${partNameId}`,
        "type-id": typeId,
        "part-name-id": partNameId,
        name: partName.trim(),
        enabled: true,
      };
      const issuedPartNumber = Number.parseInt(partNameId, 10);
      let categories = draft.categories.map((candidate) => ({ ...candidate }));
      if (isNewCategory) {
        categories = [
          ...categories,
          {
            "type-id": typeId,
            name: categoryName,
            "sort-order": Math.max(0, ...draft.categories.map((item) => item["sort-order"])) + 1,
            enabled: true,
            "next-part-number": issuedPartNumber + 1,
          } satisfies PartCategory,
        ];
      } else {
        categories = categories.map((candidate) => {
          if (candidate["type-id"] !== typeId) {
            return candidate;
          }
          return {
            ...candidate,
            "next-part-number": issuedPartNumber + 1,
          };
        });
      }
      setDraft({ ...draft, categories, parts: [...draft.parts, nextPart] });
      setSelectedTypeId(typeId);
      setNewCategoryName("");
      setNewTypeId("");
      setPartName("");
    } catch (caughtError) {
      setError(formErrorMessage(caughtError, "パーツを追加できませんでした。"));
    }
  }

  const updatePart = useCallback((partId: string, values: Partial<PartEntry>) => {
    setDraft((current) => ({
      ...current,
      parts: current.parts.map((part) => part["part-id"] === partId ? { ...part, ...values } : part),
    }));
  }, []);

  const deletePart = useCallback((part: PartEntry) => {
    if (usedPartIds.has(part["part-id"])) {
      setError("大会で使用済みのパーツは物理削除できません。無効化してください。");
      return;
    }
    setDraft((current) => ({
      ...current,
      parts: current.parts.filter((candidate) => candidate["part-id"] !== part["part-id"]),
    }));
  }, [usedPartIds]);

  function moveCategory(typeId: string, direction: -1 | 1) {
    const categories = [...sortedCategories];
    const index = categories.findIndex((category) => category["type-id"] === typeId);
    const targetIndex = index + direction;
    const isOutside = index < 0 || targetIndex < 0 || targetIndex >= categories.length;
    if (isOutside) {
      return;
    }
    const current = categories[index];
    categories[index] = categories[targetIndex];
    categories[targetIndex] = current;
    setDraft((value) => ({
      ...value,
      categories: categories.map((category, categoryIndex) => ({
        ...category,
        "sort-order": categoryIndex + 1,
      })),
    }));
  }


  // 一時保存と公開で同じ入力検証を使用します。
  async function saveDraft(shouldPublish = false) {
    setError("");
    const normalizedParts = draft.parts.map((part) => ({ ...part, name: part.name.trim() }));
    const hasBlankPartName = normalizedParts.some((part) => !part.name);
    if (hasBlankPartName) {
      setError("パーツ名を空欄にはできません。");
      return;
    }
    const duplicateKeys = new Set<string>();
    const hasDuplicatePart = normalizedParts.some((part) => {
      const key = `${part["type-id"]}::${part.name}`;
      if (duplicateKeys.has(key)) {
        return true;
      }
      duplicateKeys.add(key);
      return false;
    });
    if (hasDuplicatePart) {
      setError("同じ種類に同じパーツ名を複数登録できません。");
      return;
    }
    try {
      await onSaveDraft({
        ...draft,
        parts: normalizedParts,
      }, shouldPublish);
    } catch (caught) {
      setError(formErrorMessage(caught, "パーツ情報を保存できませんでした。"));
    }
  }

  return (
    <section className="workspace-section" aria-labelledby="parts-title">
      <header className="section-heading">
        <div>
          <p className="section-kicker">PARTS MASTER</p>
          <h2 id="parts-title">パーツ</h2>
        </div>
        <span className="status-chip">{isDirty ? "公開待ち" : "公開済み"}</span>
      </header>

      <div className="split-layout">
        <div className="editor-card">
          <h3>種類の並び順</h3>
          <div className="category-order-list">
            {sortedCategories.map((category, index) => (
              <div className="category-order-row" key={category["type-id"]}>
                <span>{index + 1}</span>
                <strong>{category.name}</strong>
                <code>{category["type-id"]}</code>
                <button type="button" aria-label={`${category.name}を上へ移動`} disabled={isBusy || !index} onClick={() => moveCategory(category["type-id"], -1)}>↑</button>
                <button type="button" aria-label={`${category.name}を下へ移動`} disabled={isBusy || index === sortedCategories.length - 1} onClick={() => moveCategory(category["type-id"], 1)}>↓</button>
              </div>
            ))}
          </div>
        </div>

        <form className="editor-card" onSubmit={addPart}>
          <h3>パーツ追加</h3>
          <label>
            <span>種類</span>
            <select value={selectedTypeId} onChange={(event) => setSelectedTypeId(event.target.value)}>
              {sortedCategories.map((category) => (
                <option value={category["type-id"]} key={category["type-id"]}>{category.name} / {category["type-id"]}</option>
              ))}
              <option value={NEW_CATEGORY_VALUE}>＋ 新しい種類</option>
            </select>
          </label>
          {selectedTypeId === NEW_CATEGORY_VALUE && (
            <div className="form-grid">
              <label>
                <span>新しい種類</span>
                <input value={newCategoryName} onChange={(event) => setNewCategoryName(event.target.value)} />
              </label>
              <label>
                <span>種類ID</span>
                <input value={newTypeId} onChange={(event) => setNewTypeId(event.target.value)} />
              </label>
            </div>
          )}
          <label>
            <span>パーツ名</span>
            <input
              list="part-name-suggestions"
              value={partName}
              placeholder="入力すると候補を絞り込みます"
              onChange={(event) => setPartName(event.target.value)}
            />
            <datalist id="part-name-suggestions">
              {suggestedParts.map((part) => (
                <option key={part["part-id"]} value={part.name}>{part["part-id"]}</option>
              ))}
            </datalist>
          </label>
          <p className="field-note">パーツ名IDは種類ごとの最大値+1で自動採番し、欠番は再利用しません。</p>
          {<WorkspaceFormError message={error} />}
          <button className="secondary-action" type="submit" disabled={isBusy}>パーツを下書きへ追加</button>
        </form>
      </div>

      <div className="editor-card">
        <div className="section-heading">
          <h3>パーツ一覧</h3>
          <div className="player-editor-actions">
            <button className={integrated ? "secondary-action" : "primary-action"} type="button" disabled={isBusy} onClick={() => void saveDraft()}>
              {integrated ? "一時保存" : "変更を保存"}
            </button>
            {integrated && <button className="primary-action" type="button" disabled={isBusy} onClick={() => void saveDraft(true)}>公開</button>}
          </div>
        </div>
        <div className="parts-table-scroll">
          <table className="parts-table">
            <thead>
              <tr><th>種類</th><th>ID</th><th>パーツ名</th><th>状態</th><th>操作</th></tr>
            </thead>
            <PartsTableRows categories={sortedCategories} partsByType={sortedPartsByType}
              usedPartIds={usedPartIds} isBusy={isBusy} onUpdate={updatePart} onDelete={deletePart} />
          </table>
        </div>
        <p className="field-note">使用済みパーツは削除できません。名前変更はIDを維持するため、過去大会にも新しい名前が表示されます。</p>
      </div>
    </section>
  );
}

interface PartsTableRowsProps {
  categories: readonly PartCategory[];
  partsByType: ReadonlyMap<string, PartEntry[]>;
  usedPartIds: ReadonlySet<string>;
  isBusy: boolean;
  onUpdate: (partId: string, values: Partial<PartEntry>) => void;
  onDelete: (part: PartEntry) => void;
}

// 一覧のデータが変わらない間は、追加欄の入力などで各行を評価し直しません。
const PartsTableRows = memo(function PartsTableRows({
  categories, partsByType, usedPartIds, isBusy, onUpdate, onDelete,
}: PartsTableRowsProps) {
  return (
    <tbody>
      {categories.flatMap((category) => (partsByType.get(category["type-id"]) ?? [])
        .map((part) => (
          <tr key={part["part-id"]}>
            <td>{category.name}</td>
            <td><code>{part["part-id"]}</code></td>
            <td>
              <input aria-label={`パーツ名 ${part["part-id"]}`} value={part.name} disabled={isBusy} onChange={(event) => onUpdate(part["part-id"], { name: event.target.value })} />
            </td>
            <td>
              <label className="inline-check">
                <input type="checkbox" aria-label={`${part.enabled ? "有効" : "無効"} ${part["part-id"]}`} checked={part.enabled} disabled={isBusy} onChange={(event) => onUpdate(part["part-id"], { enabled: event.target.checked })} />
                {part.enabled ? "有効" : "無効"}
              </label>
            </td>
            <td>
              <button className="danger-button" type="button" aria-label={`${usedPartIds.has(part["part-id"]) ? "使用済み" : "削除"} ${part["part-id"]}`} disabled={isBusy || usedPartIds.has(part["part-id"])} onClick={() => onDelete(part)}>
                {usedPartIds.has(part["part-id"]) ? "使用済み" : "削除"}
              </button>
            </td>
          </tr>
        )))}
    </tbody>
  );
});
