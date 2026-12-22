import { MAX_TOURNAMENT_ONLY_PARTICIPANTS, PRELIMINARY_GROUPS } from "@shared/constants";
import type {
  FinalsAdvanceMode,
  FinalsAdvanceCounts,
  PreliminaryLeagueCount,
  PreliminaryMatchCountsByLeagueSize,
  TournamentFormat,
  TournamentRecord,
} from "@shared/types";
import { availablePreliminaryLeagueCounts, defaultPreliminaryMatchCountForLeagueSize, leagueCapacitiesFor, preliminaryLeagueSizeKey } from "@core/league";
import { MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS } from "@core/tournament-plan";
import { preliminaryLeagueDisplayName } from "@shared/preliminary";
import { defaultFinalsAdvanceCounts, finalsAdvanceCounts } from "@core/finalsSettings";

export const PLACEMENT_RATING_PROTECTION_TEXT = {
  label: "次回組み分けレート保護",
  note: "ONの場合、この大会で開催前よりレートが下がった参加者は、次に参加する大会の自動組み分けで1回だけ開催前レートを使います。実レート・総当たり表・印刷物には表示しません。",
} as const;

export const LEAGUE_COUNT_OPTIONS: PreliminaryLeagueCount[] = [1, 2, 3];

export const TOURNAMENT_FORMAT_LABELS: Record<TournamentFormat, string> = {
  "league-and-tournament": "総当たり＋トーナメント",
  "league-only": "総当たりのみ",
  "tournament-only": "トーナメントのみ",
};

/** 作成時と修正時で、同じ大会形式には同じ参加枠上限を使います。 */
export function participantSelectionLimitForFormat(format: TournamentFormat): number {
  return format === "tournament-only"
    ? MAX_TOURNAMENT_ONLY_PARTICIPANTS
    : MAX_AUTOMATIC_TOURNAMENT_PARTICIPANTS;
}

/**
 * 全リーグが既定値なら進出枠の設定を省略し、変更があれば対象全リーグの値を保存します。
 * 未指定の大会は従来の固定トーナメント配置を維持できます。
 */
export function configuredFinalsAdvanceCounts(
  leagueCount: PreliminaryLeagueCount,
  mode: FinalsAdvanceMode,
  participantCount: number,
  selections: FinalsAdvanceCounts,
): FinalsAdvanceCounts | undefined {
  const defaults = defaultFinalsAdvanceCounts(leagueCount, mode, participantCount);
  const groups = PRELIMINARY_GROUPS.slice(0, leagueCount);
  const counts: FinalsAdvanceCounts = {};
  for (const group of groups) {
    counts[group] = selections[group] ?? defaults[group] ?? 0;
  }
  const hasCustomCount = groups.some((group) => counts[group] !== (defaults[group] ?? 0));
  return hasCustomCount ? counts : undefined;
}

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
    return "参加者を選択するとリーグ人数を表示します。";
  }
  const capacities = leagueCapacitiesFor(participantCount, leagueCount);
  return capacities
    .map((capacity, index) => {
      const groupName = PRELIMINARY_GROUPS[index];
      return `${preliminaryLeagueDisplayName(leagueCount, groupName)} ${capacity}名`;
    })
    .join(" / ");
}


function sortedUniqueLeagueSizes(capacities: readonly number[]): number[] {
  return [...new Set(capacities)].sort((left, right) => right - left);
}

export function uniqueLeagueSizes(participantCount: number, leagueCount: PreliminaryLeagueCount): number[] {
  return sortedUniqueLeagueSizes(leagueCapacitiesFor(participantCount, leagueCount));
}

export function preliminaryFormOptions(
  participantCount: number,
  leagueCount: PreliminaryLeagueCount,
  tournamentFormat: TournamentFormat,
) {
  const capacities = leagueCapacitiesFor(participantCount, leagueCount);
  const hasPreliminary = tournamentFormat !== "tournament-only";
  let availableLeagueCounts: PreliminaryLeagueCount[] = [];
  if (tournamentFormat === "league-only") {
    availableLeagueCounts = [1];
  } else if (hasPreliminary) {
    availableLeagueCounts = availablePreliminaryLeagueCounts(participantCount);
  }
  return {
    capacities,
    availableLeagueCounts,
    leagueSizes: hasPreliminary ? sortedUniqueLeagueSizes(capacities) : [],
  };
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

function legacyMatchCountsByLeagueSize(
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

function tournamentMatchCountSummary(tournament: TournamentRecord): string {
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
  const beyCollection = tournament["collect-bey-data"] === false ? "ベイ収集なし" : "ベイ収集あり";
  if (tournamentFormat === "tournament-only") {
    const thirdPlace = tournament["finals-third-place-match"] === false ? "3位決定戦なし" : "3位決定戦あり";
    const format = tournament["tournament-seed-slots"] ? "トーナメントのみ（レート優先）" : "トーナメントのみ";
    return `${format} / ${thirdPlace} / ${beyCollection}`;
  }
  if (tournamentFormat === "league-only") {
    return `総当たりのみ / ${tournamentMatchCountSummary(tournament)} / ${beyCollection}`;
  }
  const counts = finalsAdvanceCounts(tournament);
  const groupNames = PRELIMINARY_GROUPS.slice(0, tournament["preliminary-league-count"]);
  const qualifiers = groupNames.map((group) => `${group}${counts[group] ?? 0}名`).join("/");
  const mode = tournament["finals-advance-mode"] === "balanced" ? "均等" : "通常";
  const thirdPlace = tournament["finals-third-place-match"] === false ? "3位決定戦なし" : "3位決定戦あり";

  return `${tournament["preliminary-league-count"]}リーグ / ${tournamentMatchCountSummary(tournament)} / 決勝${qualifiers}・${mode}・${thirdPlace} / ${beyCollection}`;
}

/** 保存形式から編集フォームの値へ変換します。未指定の旧データは従来の初期値で表示します。 */
export function tournamentEditFormValues(tournament: TournamentRecord) {
  return {
    name: tournament["tournament-name"],
    heldOn: tournament["held-on"],
    participantIds: [...tournament["participant-ids"]],
    tournamentFormat: tournament["tournament-format"] ?? "league-and-tournament",
    tournamentSeedPlayerIds: [...(tournament["tournament-seed-player-ids"] ?? [])],
    ratingPrioritySeeding: tournament["tournament-seed-slots"] !== undefined,
    groupAssignments: Object.fromEntries(PRELIMINARY_GROUPS.map(groupName => [
      groupName, [...(tournament["preliminary-groups"][groupName] ?? [])],
    ])),
    leagueCount: tournament["preliminary-league-count"],
    matchCount: tournament["preliminary-match-count"],
    matchCountsByLeagueSize: tournament["preliminary-match-counts-by-league-size"] ?? legacyMatchCountsByLeagueSize(
      tournament["participant-ids"].length, tournament["preliminary-league-count"], tournament["preliminary-match-count"],
    ),
    finalsMode: tournament["finals-advance-mode"],
    finalsCounts: tournament["finals-advance-counts"] ?? {},
    finalsThirdPlaceMatch: tournament["finals-third-place-match"] !== false,
    collectBeyData: tournament["collect-bey-data"] !== false,
    grantsNextPlacementRatingProtection: !!tournament["grants-next-placement-rating-protection"],
    placements: Array.from({ length: 4 }, (_, index) => tournament["placement-player-ids"][index] ?? ""),
  };
}

export const ROUND_ROBIN_FINAL_RESULT_NOTE = " 総当たり順位をそのまま最終順位にします。";
