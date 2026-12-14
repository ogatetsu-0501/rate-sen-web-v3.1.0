import { currentTimestamp } from "@shared/date";
import type { RatingStateDocument } from "@shared/types/rating";
import { createInitialRatingState } from "@core/glicko2";
import { buildMatchRatingBasis, privateRatingChangesByMatch, recalculateRatings } from "@core/rating";
import { replayRatings } from "@core/ratingReplay";
import { readWorkspaceConnection } from "@workspace/lib/workspaceConnection";
import type { WorkspaceData } from "@workspace/types/workspaceType";

export type WorkspaceRatingInput = Pick<WorkspaceData,
  "players" | "tournaments" | "rating-replay-prefix" | "rating-replay-history">;

export type WorkspaceRatingResult = Pick<WorkspaceData, "tournaments" | "rating-replay-history"> & {
  "rating-state": RatingStateDocument;
};

/** Cloudflare版は確定済み履歴を再利用し、変更位置からだけ計算します。 */
export function recalculateWorkspaceRating(source: WorkspaceRatingInput): WorkspaceRatingResult {
  const usesStaticPublication = readWorkspaceConnection().mode !== "legacy-hosting";
  const history = source["rating-replay-history"];
  const hasFinalized = source.tournaments.some(bundle => !!bundle.tournament["finalized-at"]);
  // 移行済み大会を初期状態から再計算してはいけません。
  if (usesStaticPublication && !history && hasFinalized) {
    throw new Error("確定済みレート履歴がありません。移行データを復元してください。");
  }
  const replayHistory = history ?? (usesStaticPublication ? { version: 1 as const, checkpoints: [], resets: [] } : undefined);
  const prefix = source["rating-replay-prefix"];
  if (prefix?.length && !history) throw new Error("確定済みレート履歴がありません。");
  const replay = replayHistory ? replayRatings(source.players, source.tournaments, replayHistory, prefix) : undefined;
  // Firebase正式版の既存経路は変更しません。
  const calculation = replay ?? recalculateRatings(source.players, source.tournaments);
  // リセットや要約を除いた最後の大会は、計算済みのイベント順から取得します。
  const lastTournamentId = replay?.lastBundleTournamentId
    ?? Object.keys(calculation["tournament-results"]).at(-1) ?? "";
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
