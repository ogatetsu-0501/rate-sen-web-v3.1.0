interface TournamentSeedModeControlProps {
  enabled: boolean;
  onChange: (value: boolean) => void;
}

export function TournamentSeedModeControl({ enabled, onChange }: TournamentSeedModeControlProps) {
  return (
    <label>
      <span>トーナメントの組み分け</span>
      <select value={enabled ? "rating-priority" : "standard"}
        onChange={event => onChange(event.currentTarget.value === "rating-priority")}>
        <option value="standard">標準（レート順）</option>
        <option value="rating-priority">レート優先（1500以下均等・段階シード）</option>
      </select>
    </label>
  );
}
