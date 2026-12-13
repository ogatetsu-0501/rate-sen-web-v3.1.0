import { PRELIMINARY_GROUPS } from "@shared/constants";
import type { FinalsAdvanceCounts, FinalsAdvanceMode, PreliminaryGroupName, PreliminaryLeagueCount } from "@shared/types";
import { normalizedFinalsMode } from "./tournamentFormModel";

interface TournamentFinalsControlsProps {
  leagueCount: PreliminaryLeagueCount;
  finalsMode: FinalsAdvanceMode;
  finalsCounts: FinalsAdvanceCounts;
  leagueCapacities: readonly number[];
  defaultFinalsCounts: FinalsAdvanceCounts;
  isEditing?: boolean;
  onModeChange: (mode: FinalsAdvanceMode) => void;
  onAdvancingChange: (group: PreliminaryGroupName, count: number) => void;
}

/** 作成・編集で共通の決勝方式とリーグ別進出数を表示します。 */
export function TournamentFinalsControls({
  leagueCount, finalsMode, finalsCounts, leagueCapacities, defaultFinalsCounts,
  isEditing = false, onModeChange, onAdvancingChange,
}: TournamentFinalsControlsProps) {
  return (
    <>
      <label>
        <span>決勝トーナメント方式</span>
        <select
          value={normalizedFinalsMode(leagueCount, finalsMode)}
          disabled={leagueCount === 1}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (leagueCount !== 1 && (value === "standard" || value === "balanced")) onModeChange(value);
          }}
        >
          <option value="standard">通常配置</option>
          <option value="balanced">均等人数勝ち上がり</option>
        </select>
      </label>
      {PRELIMINARY_GROUPS.slice(0, leagueCount).map((groupName, index) => {
        const maxAdvancing = leagueCapacities[index] ?? 0;
        const options = Array.from({ length: maxAdvancing + 1 }, (_, count) => count);
        const selected = finalsCounts[groupName] ?? defaultFinalsCounts[groupName] ?? 0;
        return (
          <label key={groupName}>
            <span>{groupName}リーグ：決勝進出数{isEditing ? "（修正）" : ""}</span>
            <select
              value={selected}
              onChange={(event) => {
                const value = options.find((count) => String(count) === event.currentTarget.value);
                if (value !== undefined) onAdvancingChange(groupName, value);
              }}
            >
              {options.map((count) => (
                <option key={count} value={count}>{count}名</option>
              ))}
            </select>
          </label>
        );
      })}
    </>
  );
}
