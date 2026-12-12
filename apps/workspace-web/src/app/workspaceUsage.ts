import type { TournamentRecord } from "@shared/types";

type WorkspaceUsageBundle = {
  tournament: Pick<TournamentRecord, "participant-ids" | "bey-entries">;
};

/** 大会履歴に出る選手とパーツを、編集・削除の前に一度の走査で控えます。 */
export function collectWorkspaceUsage(tournaments: readonly WorkspaceUsageBundle[]) {
  const usedPartIds = new Set<string>();
  const protectedPlayerIds = new Set<string>();
  for (const { tournament } of tournaments) {
    for (const playerId of tournament["participant-ids"]) protectedPlayerIds.add(playerId);
    for (const beys of Object.values(tournament["bey-entries"] ?? {})) {
      for (const bey of beys) {
        for (const partId of bey.parts) usedPartIds.add(partId);
      }
    }
  }
  return { usedPartIds, protectedPlayerIds };
}
