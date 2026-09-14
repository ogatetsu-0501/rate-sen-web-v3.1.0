export { preliminaryLeagueDisplayName } from "@shared/preliminary";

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
