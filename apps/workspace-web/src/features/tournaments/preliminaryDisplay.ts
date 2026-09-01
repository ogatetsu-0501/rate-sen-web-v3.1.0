import { PRELIMINARY_GROUPS } from "@shared/constants";
import type {
  PreliminaryGroupName,
  PreliminaryLeagueCount,
} from "@shared/types";

const SINGLE_LEAGUE_NAME = "レギュラーリーグ";
const TWO_LEAGUE_NAMES = ["グレードリーグ", "オープンリーグ"] as const;
const THREE_LEAGUE_NAMES = ["エリートリーグ", "レギュラーリーグ", "オープンリーグ"] as const;

/**
 * 管理者画面に表示する予選リーグ名を返します。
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

/**
 * 管理者画面・印刷用の参加者枠をA/B/C…で表します。
 * 26人を超える場合もAA/AB…と続けて、番号表記へ戻らないようにします。
 */
export function participantSlotLabel(slotIndex: number): string {
  let value = slotIndex + 1;
  let label = "";

  while (value > 0) {
    const remainder = (value - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    value = Math.floor((value - 1) / 26);
  }

  return label || "?";
}
