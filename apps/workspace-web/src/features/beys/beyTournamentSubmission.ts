import { TOURNAMENT_BEY_COUNT } from "@shared/constants";
import type { BeyDefinition, PartsData, TournamentRecord } from "@shared/types";
import { sortPartIds, validateBeyDefinitions } from "@core/parts";

/** 1人分の登録を検証して整形する。ほかの選手の登録はそのまま保持する。 */
export function prepareBeyTournamentSubmission(
  tournament: TournamentRecord,
  playerId: string,
  beys: BeyDefinition[],
  partsData: PartsData,
  isComplete: (bey: BeyDefinition) => boolean,
): TournamentRecord {
  validateBeyDefinitions(beys, partsData.parts, TOURNAMENT_BEY_COUNT);
  // 旧大会データは読み取り可能のまま、新規保存時にのみ完全な構成を要求する。
  for (const [index, bey] of beys.entries()) {
    if (!isComplete(bey)) {
      throw new Error(`ベイ${index + 1}はブレード・ラチェット・ビットの構成を完成させてください。`);
    }
  }
  return {
    ...tournament,
    "bey-entries": {
      ...tournament["bey-entries"],
      [playerId]: beys.map((bey) => ({ parts: sortPartIds(partsData, bey.parts) })),
    },
  };
}
