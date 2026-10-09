import { PRELIMINARY_GROUPS } from "@shared/constants";
import type {
  FinalsAdvanceMode,
  PreliminaryLeagueCount,
  PreliminaryMatchCountsByLeagueSize,
  TournamentFormat,
  TournamentRecord,
} from "@shared/types";
import {
  availablePreliminaryLeagueCounts,
  defaultPreliminaryMatchCountForLeagueSize,
  leagueCapacitiesFor,
  preliminaryLeagueSizeKey,
} from "@core/index";
import { preliminaryLeagueDisplayName } from "./preliminaryDisplay";

export const LEAGUE_COUNT_OPTIONS: PreliminaryLeagueCount[] = [1, 2, 3];

export const TOURNAMENT_FORMAT_LABELS: Record<TournamentFormat, string> = {
  "league-and-tournament": "総当たり＋トーナメント",
  "league-only": "総当たりのみ",
  "tournament-only": "トーナメントのみ",
};

export function createTournamentId(heldOn: string): string {
  const datePart = heldOn.replaceAll("-", "") || "undated";
  return `tournament-${datePart}-${crypto.randomUUID().slice(0, 8)}`;
}

export function nextLeagueCount(
  participantCount: number,
  currentLeagueCount: PreliminaryLeagueCount,
): PreliminaryLeagueCount {
  const availableLeagueCounts = availablePreliminaryLeagueCounts(participantCount);
  return availableLeagueCounts.includes(currentLeagueCount)
    ? currentLeagueCount
    : availableLeagueCounts.at(0) ?? 1;
}

export function normalizedFinalsMode(
  leagueCount: PreliminaryLeagueCount,
  finalsMode: FinalsAdvanceMode,
): FinalsAdvanceMode {
  return leagueCount === 1 ? "standard" : finalsMode;
}

export function formatCapacityPreview(
  participantCount: number,
  leagueCount: PreliminaryLeagueCount,
): string {
  if (!participantCount) {
    return "参加予定人数を入力するとリーグ人数を表示します。";
  }
  const capacities = leagueCapacitiesFor(participantCount, leagueCount);
  return capacities
    .map((capacity, index) => {
      const groupName = PRELIMINARY_GROUPS[index];
      return `${preliminaryLeagueDisplayName(leagueCount, groupName)} ${capacity}名`;
    })
    .join(" / ");
}


export function uniqueLeagueSizes(participantCount: number, leagueCount: PreliminaryLeagueCount): number[] {
  return [...new Set(leagueCapacitiesFor(participantCount, leagueCount))].sort((left, right) => right - left);
}

export function defaultMatchCountsByLeagueSize(
  participantCount: number,
  leagueCount: PreliminaryLeagueCount,
): PreliminaryMatchCountsByLeagueSize {
  const counts: PreliminaryMatchCountsByLeagueSize = {};
  for (const size of uniqueLeagueSizes(participantCount, leagueCount)) {
    counts[preliminaryLeagueSizeKey(size)] = defaultPreliminaryMatchCountForLeagueSize(size);
  }
  return counts;
}

export function legacyMatchCountsByLeagueSize(
  participantCount: number,
  leagueCount: PreliminaryLeagueCount,
  fallback: number,
): PreliminaryMatchCountsByLeagueSize {
  return Object.fromEntries(
    uniqueLeagueSizes(participantCount, leagueCount).map((size) => [
      preliminaryLeagueSizeKey(size),
      fallback,
    ]),
  );
}

export function matchCountForSize(
  counts: PreliminaryMatchCountsByLeagueSize,
  size: number,
  fallback: number,
): number {
  return counts[preliminaryLeagueSizeKey(size)] ?? fallback;
}

export function tournamentMatchCountSummary(tournament: TournamentRecord): string {
  const sizes = uniqueLeagueSizes(
    tournament["participant-ids"].length,
    tournament["preliminary-league-count"],
  );
  return sizes.map((size) => {
    const count = matchCountForSize(
      tournament["preliminary-match-counts-by-league-size"] ?? {},
      size,
      tournament["preliminary-match-count"],
    );
    return `${size}名:${count}試合`;
  }).join(" / ");
}

export function tournamentStructureLabel(tournament: TournamentRecord): string {
  const tournamentFormat = tournament["tournament-format"] ?? "league-and-tournament";
  if (tournamentFormat === "tournament-only") {
    return "トーナメントのみ";
  }
  if (tournamentFormat === "league-only") {
    return `総当たりのみ / ${tournamentMatchCountSummary(tournament)}`;
  }
  return `${tournament["preliminary-league-count"]}リーグ / ${tournamentMatchCountSummary(tournament)} / 決勝あり`;
}
