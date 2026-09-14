import { PRELIMINARY_GROUPS } from "./constants";
import type { PreliminaryGroupName, PreliminaryLeagueCount } from "./types";

const SINGLE_LEAGUE_NAME = "レギュラーリーグ";
const TWO_LEAGUE_NAMES = ["グレードリーグ", "オープンリーグ"] as const;
const THREE_LEAGUE_NAMES = ["エリートリーグ", "レギュラーリーグ", "オープンリーグ"] as const;

/**
 * 予選リーグの表示名を返します。
 * 内部データのA/B/Cは既存ロジックとの互換性のため変更しません。
 */
export function preliminaryLeagueDisplayName(
  leagueCount: PreliminaryLeagueCount,
  groupName: PreliminaryGroupName,
): string {
  const groupIndex = PRELIMINARY_GROUPS.indexOf(groupName);

  if (leagueCount === 3) {
    return THREE_LEAGUE_NAMES[groupIndex] ?? `${groupName}グループ`;
  }
  if (leagueCount === 2) {
    return TWO_LEAGUE_NAMES[groupIndex] ?? `${groupName}グループ`;
  }
  return SINGLE_LEAGUE_NAME;
}
