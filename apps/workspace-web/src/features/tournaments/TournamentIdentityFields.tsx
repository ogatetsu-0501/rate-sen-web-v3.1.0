import type { TournamentFormat } from "@shared/types";
import { TOURNAMENT_FORMAT_LABELS } from "./tournamentFormModel";

function isTournamentFormat(value: string): value is TournamentFormat {
  return Object.hasOwn(TOURNAMENT_FORMAT_LABELS, value);
}

interface TournamentIdentityFieldsProps {
  name: string;
  heldOn: string;
  format: TournamentFormat;
  onNameChange: (value: string) => void;
  onHeldOnChange: (value: string) => void;
  onFormatChange: (value: TournamentFormat) => void;
}

export function TournamentIdentityFields({
  name, heldOn, format, onNameChange, onHeldOnChange, onFormatChange,
}: TournamentIdentityFieldsProps) {
  return (
    <>
      <label>
        <span>大会名</span>
        <input value={name} onChange={(event) => onNameChange(event.target.value)} />
      </label>
      <label>
        <span>開催日</span>
        <input type="date" value={heldOn} onChange={(event) => onHeldOnChange(event.target.value)} />
      </label>
      <label>
        <span>大会形式</span>
        <select value={format} onChange={(event) => {
          const value = event.currentTarget.value;
          if (isTournamentFormat(value)) onFormatChange(value);
        }}>
          {Object.entries(TOURNAMENT_FORMAT_LABELS).map(([value, label]) => (
            <option value={value} key={value}>{label}</option>
          ))}
        </select>
      </label>
    </>
  );
}
