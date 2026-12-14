import type { TournamentSelectionOption } from "./tournamentSelectionOptions";

interface TournamentSelectProps {
  options: readonly TournamentSelectionOption[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel?: string;
  includePlaceholder?: boolean;
}

/** 大会の表示順・選択値は呼び出し元が管理し、フォームの選択欄だけを共用します。 */
export function TournamentSelect({
  options, value, onChange, ariaLabel, includePlaceholder = false,
}: TournamentSelectProps) {
  return (
    <select aria-label={ariaLabel} value={value} onChange={(event) => onChange(event.target.value)}>
      {includePlaceholder && <option value="">選択してください</option>}
      {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
    </select>
  );
}
