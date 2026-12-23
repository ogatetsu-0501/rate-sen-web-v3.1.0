import { PRELIMINARY_GROUPS } from "@shared/constants";
import type {
  FinalsAdvanceCounts,
  FinalsAdvanceMode,
  PreliminaryLeagueCount,
  TournamentRecord,
} from "@shared/types";
import { leagueCapacitiesFor } from "./league";

/** 変更していない大会は、従来の進出人数・組み合わせをそのまま使用します。 */
export function defaultFinalsAdvanceCounts(
  leagueCount: PreliminaryLeagueCount,
  mode: FinalsAdvanceMode,
  participantCount = 24,
): FinalsAdvanceCounts {
  let preset: FinalsAdvanceCounts;
  if (leagueCount === 1) {
    preset = { A: 4 };
  } else if (leagueCount === 2) {
    preset = mode === "balanced" ? { A: 4, B: 4 } : { A: 5, B: 3 };
  } else {
    preset = mode === "balanced" ? { A: 3, B: 3, C: 3 } : { A: 6, B: 3, C: 3 };
  }

  // 従来のA6などの空き枠はBYEです。参加人数が少なくてもデフォルトの組み合わせを維持します。
  const capacities = leagueCapacitiesFor(participantCount, leagueCount);
  const counts: FinalsAdvanceCounts = {};
  for (let index = 0; index < leagueCount; index += 1) {
    const group = PRELIMINARY_GROUPS[index];
    counts[group] = Math.min(capacities[index] ?? 0, preset[group] ?? 0);
  }
  return counts;
}

/** 進出人数の設定全体がないときだけ既定値を使います。設定済みのリーグの0名はそのまま返します。 */
export function finalsAdvanceCounts(tournament: TournamentRecord): FinalsAdvanceCounts {
  return (
    tournament["finals-advance-counts"] ??
    defaultFinalsAdvanceCounts(
      tournament["preliminary-league-count"],
      tournament["finals-advance-mode"],
      tournament["participant-ids"].length,
    )
  );
}

/** 設定内で省略されたリーグは0名として比較し、全リーグが既定値と一致すれば従来の固定配置を使います。 */
export function hasCustomFinalsAdvanceCounts(tournament: TournamentRecord): boolean {
  const configured = tournament["finals-advance-counts"];
  if (!configured) {
    return false;
  }
  const defaults = defaultFinalsAdvanceCounts(
    tournament["preliminary-league-count"],
    tournament["finals-advance-mode"],
    tournament["participant-ids"].length,
  );
  return PRELIMINARY_GROUPS.some((groupName) => {
    return (configured[groupName] ?? 0) !== (defaults[groupName] ?? 0);
  });
}

/**
 * 進出枠をリーグ内順位で並べて、上位者が各山に分散するようシード化します。
 * モードは既存の固定配置に適用し、独自進出数では順位優先の共通シード配置にします。
 */
export function customFinalsSeedLabels(tournament: TournamentRecord): string[] {
  const counts = finalsAdvanceCounts(tournament);
  const labels: string[] = [];
  const maxRank = Math.max(0, ...PRELIMINARY_GROUPS.map((group) => counts[group] ?? 0));
  for (let rank = 1; rank <= maxRank; rank += 1) {
    for (const group of PRELIMINARY_GROUPS) {
      if (rank <= (counts[group] ?? 0)) {
        labels.push(`${group}${rank}`);
      }
    }
  }
  return labels;
}
