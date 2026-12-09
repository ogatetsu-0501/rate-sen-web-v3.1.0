import { currentTimestamp } from "@shared/date";
import type { RatingStateDocument } from "@shared/types/rating";
import { createInitialRatingState } from "@core/glicko2";
import { buildMatchRatingBasis, privateRatingChangesByMatch, recalculateRatings } from "@core/rating";
import { ratingReplayEvents, replayRatings } from "@core/ratingReplay";
import type { WorkspaceData } from "@workspace/types/workspaceType";

export type WorkspaceRatingInput = Pick<WorkspaceData,
  "players" | "tournaments" | "rating-replay-prefix" | "rating-replay-history">;

export type WorkspaceRatingResult = Pick<WorkspaceData, "tournaments" | "rating-replay-history"> & {
  "rating-state": RatingStateDocument;
};

/** Cloudflare版は確定済み履歴を再利用し、変更位置からだけ計算します。 */
export function recalculateWorkspaceRating(source: WorkspaceRatingInput): WorkspaceRatingResult {
  const hasPreview = !!import.meta.env.VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL;
  const history = source["rating-replay-history"];
  const hasFinalized = source.tournaments.some(bundle => !!bundle.tournament["finalized-at"]);
  // 移行済み大会を初期状態から再計算してはいけません。
  if (hasPreview && !history && hasFinalized) {
    throw new Error("確定済みレート履歴がありません。移行データを復元してください。");
  }
  const replayHistory = history ?? (hasPreview ? { version: 1 as const, checkpoints: [], resets: [] } : undefined);
  const prefix = source["rating-replay-prefix"];
  if (prefix?.length && !history) throw new Error("確定済みレート履歴がありません。");
  const replay = replayHistory ? replayRatings(source.players, source.tournaments, replayHistory, prefix) : undefined;
  // Firebase正式版の既存経路は変更しません。
  const calculation = replay ?? recalculateRatings(source.players, source.tournaments);
  const lastEvent = replayHistory
    ? ratingReplayEvents(source.tournaments, replayHistory.resets).filter(event => "bundle" in event).at(-1)
    : undefined;
  const lastTournamentId = replayHistory
    ? (lastEvent && "bundle" in lastEvent ? lastEvent.bundle.tournament["tournament-id"] : "")
    : Object.keys(calculation["tournament-results"]).at(-1) ?? "";
  const states = calculation["current-states"];
  // 未参加の登録済み選手にも初期状態を用意します。
  const players = Object.fromEntries(source.players.map(player => {
    const id = player["management-id"];
    return [id, states[id] ?? createInitialRatingState()];
  }));
  const ratingState: RatingStateDocument = {
    version: 1,
    "last-tournament-id": lastTournamentId,
    "updated-at": currentTimestamp(),
    players,
  };

  // 大会別順位と試合別変動は、同じ計算結果から生成します。
  const tournaments = source.tournaments.map(bundle => {
    const id = bundle.tournament["tournament-id"];
    const ratings = calculation["public-ratings-by-tournament"][id];
    if (!ratings) return bundle;
    const ratingResult = calculation["tournament-results"][id];
    return {
      ...bundle,
      ...(replay ? { "match-rating-basis": buildMatchRatingBasis(ratingResult) } : {}),
      tournament: { ...bundle.tournament, "public-ratings": ratings },
      "rating-changes-by-match": privateRatingChangesByMatch(calculation["tournament-results"][id]),
    };
  });
  return { tournaments, "rating-state": ratingState, "rating-replay-history": replay?.history };
}
