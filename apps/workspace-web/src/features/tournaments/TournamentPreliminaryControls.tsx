import { availablePreliminaryMatchCountsForLeagueSize, preliminaryLeagueSizeKey } from "@core/league";
import type { PreliminaryLeagueCount, PreliminaryMatchCountsByLeagueSize } from "@shared/types";
import { LEAGUE_COUNT_OPTIONS, matchCountForSize } from "./tournamentFormModel";

interface TournamentPreliminaryControlsProps {
  leagueCount: PreliminaryLeagueCount;
  availableLeagueCounts: readonly PreliminaryLeagueCount[];
  leagueSizes: readonly number[];
  matchCountsByLeagueSize: PreliminaryMatchCountsByLeagueSize;
  matchCount: number;
  leagueCountDisabled?: boolean;
  onLeagueCountChange?: (count: PreliminaryLeagueCount) => void;
  onMatchCountChange?: (sizeKey: ReturnType<typeof preliminaryLeagueSizeKey>, count: number) => void;
}

export function TournamentPreliminaryControls({
  leagueCount, availableLeagueCounts, leagueSizes, matchCountsByLeagueSize, matchCount,
  leagueCountDisabled = false, onLeagueCountChange, onMatchCountChange,
}: TournamentPreliminaryControlsProps) {
  return (
    <>
      <label>
        <span>予選リーグ数</span>
        <select
          value={leagueCount}
          disabled={leagueCountDisabled || !onLeagueCountChange}
          onChange={(event) => {
            const value = availableLeagueCounts.find((count) => String(count) === event.currentTarget.value);
            if (!leagueCountDisabled && value !== undefined) onLeagueCountChange?.(value);
          }}
        >
          {LEAGUE_COUNT_OPTIONS.map((value) => (
            <option value={value} key={value} disabled={!availableLeagueCounts.includes(value)}>
              {value}リーグ
            </option>
          ))}
        </select>
      </label>
      {leagueSizes.map((leagueSize) => {
        const options = availablePreliminaryMatchCountsForLeagueSize(leagueSize);
        const sizeKey = preliminaryLeagueSizeKey(leagueSize);
        const selectedCount = matchCountForSize(matchCountsByLeagueSize, leagueSize, matchCount);
        return (
          <label key={sizeKey}>
            <span>{leagueSize}人リーグ：1人あたり予選試合数</span>
            <select
              value={selectedCount}
              disabled={!onMatchCountChange || !options.length}
              onChange={(event) => {
                const value = options.find((count) => String(count) === event.currentTarget.value);
                if (value !== undefined) onMatchCountChange?.(sizeKey, value);
              }}
            >
              {!options.length && <option value={0}>選択不可</option>}
              {options.map((value) => (
                <option value={value} key={value}>{value}試合</option>
              ))}
            </select>
          </label>
        );
      })}
    </>
  );
}
