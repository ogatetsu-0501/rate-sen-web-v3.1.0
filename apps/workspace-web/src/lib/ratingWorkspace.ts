import { currentTimestamp } from "@shared/date";
import type { RatingStateDocument } from "@shared/types";
import { recalculateRatings, createInitialRatingState, privateRatingChangesByMatch } from "@core/index";
import type { WorkspaceData } from "@workspace/types/workspaceType";

/**
 * 全大会を共通のGlicko-2計算で再計算します。
 * 年度切り替え・不参加期間の扱いも公開データ生成と同じ実装を使います。
 */
export function recalculateWorkspaceData(source: WorkspaceData): WorkspaceData {
  const calculation = recalculateRatings(source.players, source.tournaments);
  const states = calculation["current-states"];
  // 未参加の登録済み選手にも初期状態を用意します。
  const players = Object.fromEntries(source.players.map(player => {
    const id = player["management-id"];
    return [id, states[id] ?? createInitialRatingState()];
  }));
  const ratingState: RatingStateDocument = {
    version: 1,
    "last-tournament-id": Object.keys(calculation["tournament-results"]).at(-1) ?? "",
    "updated-at": currentTimestamp(),
    players,
  };

  // 大会別順位と試合別変動は、同じ計算結果から生成します。
  const tournaments = source.tournaments.map(bundle => {
    const id = bundle.tournament["tournament-id"];
    const ratings = calculation["public-ratings-by-tournament"][id];
    if (!ratings) return bundle;
    return {
      ...bundle,
      tournament: { ...bundle.tournament, "public-ratings": ratings },
      "rating-changes-by-match": privateRatingChangesByMatch(calculation["tournament-results"][id]),
    };
  });
  return { ...source, tournaments, "rating-state": ratingState };
}
