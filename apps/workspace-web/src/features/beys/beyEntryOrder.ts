import { PRELIMINARY_GROUPS } from "@shared/constants";
import type { TournamentRecord } from "@shared/types";
import { preliminaryLeagueDisplayName } from "@shared/preliminary";
import type { BeyEntryGroup } from "./types";

/** 結果入力と同じA/B/C順・予選表の枠順。順位確定後も並びを変更しません。 */
export function beyEntryGroups(tournament: TournamentRecord, integrated: boolean): BeyEntryGroup[] {
  const participantIds = tournament["participant-ids"];
  const usesLeagueOrder = integrated && tournament["tournament-format"] !== "tournament-only";
  if (!usesLeagueOrder) return [{ key: "participants", label: "", playerIds: participantIds }];
  const groups: BeyEntryGroup[] = [];
  const participants = new Set(participantIds);
  const seen = new Set<string>();
  for (const groupName of PRELIMINARY_GROUPS) {
    const playerIds: string[] = [];
    for (const id of tournament["preliminary-groups"][groupName] ?? []) {
      const isAvailable = participants.has(id) && !seen.has(id);
      if (!isAvailable) continue;
      playerIds.push(id);
      seen.add(id);
    }
    if (!playerIds.length) continue;
    groups.push({
      key: groupName,
      label: preliminaryLeagueDisplayName(tournament["preliminary-league-count"], groupName),
      playerIds,
    });
  }
  // 旧データにリーグ未所属の選手がいても登録対象から漏らしません。
  const remaining = participantIds.filter(id => !seen.has(id));
  if (remaining.length) groups.push({ key: "unassigned", label: "未所属", playerIds: remaining });
  return groups;
}
