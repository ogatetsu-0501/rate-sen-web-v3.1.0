import type { PartsData } from "@shared/types";
import { FINISH_LABELS, FINISH_POINTS } from "./battleAnalysis";
import type { FinishType } from "./types";
import { ALL_PART_TYPES } from "./battleAnalysisPartOptions";

const FINISHES: FinishType[] = ["spin", "over", "burst", "extreme"];

interface BattleSideEditorProps {
  label: string;
  dataListId: string;
  selectedParts: readonly { id: string; name: string }[];
  candidates: readonly Pick<PartsData["parts"][number], "part-id" | "name">[];
  categories: readonly Pick<PartsData["categories"][number], "type-id" | "name">[];
  categoryId: string;
  partSearch: string;
  isLocked: boolean;
  canRecord: boolean;
  onRemovePart: (partId: string) => void;
  onChangeCategory: (categoryId: string) => void;
  onSearch: (search: string) => void;
  onAddPart: () => void;
  onRecordResult: (finish: FinishType) => void;
}

export function BattleSideEditor({
  label, dataListId, selectedParts, candidates, categories, categoryId, partSearch,
  isLocked, canRecord, onRemovePart, onChangeCategory, onSearch, onAddPart, onRecordResult,
}: BattleSideEditorProps) {
  return (
    <article className="data-panel battle-analysis__side">
      <h2>{label}</h2>
      <div className="battle-analysis__parts">
        {selectedParts.map(({ id, name }) => (
          <button
            type="button"
            key={id}
            disabled={isLocked}
            onClick={() => onRemovePart(id)}
            title="タップするとパーツを外します"
          >{name} <span aria-hidden="true">×</span></button>
        ))}
        {!selectedParts.length && <small>パーツ未選択</small>}
      </div>
      <div className="battle-analysis__pickers">
        <label>
          <span>種類</span>
          <select
            aria-label={`${label}のパーツ種類`}
            disabled={isLocked}
            value={categoryId}
            onChange={(event) => onChangeCategory(event.target.value)}
          >
            <option value={ALL_PART_TYPES}>すべて</option>
            {categories.map((category) => (
              <option key={category["type-id"]} value={category["type-id"]}>{category.name}</option>
            ))}
          </select>
        </label>
        <label>
          <span>パーツ名</span>
          <input
            aria-label={`${label}のパーツ名`}
            disabled={isLocked}
            list={dataListId}
            placeholder="パーツ名を検索"
            value={partSearch}
            onChange={(event) => onSearch(event.target.value)}
          />
          <datalist id={dataListId}>
            {candidates.map((part) => (
              <option key={part["part-id"]} value={part.name}>{part["part-id"]}</option>
            ))}
          </datalist>
        </label>
        <button
          type="button"
          className="battle-analysis__add"
          disabled={isLocked || !partSearch.trim()}
          onClick={onAddPart}
        >パーツを追加</button>
      </div>

      <h3>{label}の勝ち方</h3>
      <div className="battle-analysis__finishes">
        {FINISHES.map((finish) => (
          <button
            key={finish}
            type="button"
            disabled={!canRecord}
            onClick={() => onRecordResult(finish)}
            aria-label={`${label}の${FINISH_LABELS[finish]}フィニッシュ`}
          >
            <strong>{FINISH_LABELS[finish]}</strong>
            <small>{FINISH_POINTS[finish]}pt</small>
          </button>
        ))}
      </div>
    </article>
  );
}
