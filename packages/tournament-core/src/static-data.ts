import {
  ANONYMOUS_DISPLAY_PREFIX,
  PRELIMINARY_ROUND,
  STATIC_DATA_PATHS,
} from "@shared/constants";
import { encryptJson } from "@shared/crypto";
import type {
  MatchRecord,
  MonthlyTournamentData,
  MonthlyTournamentEntry,
  MonthlyTournamentPrivateData,
  PartsData,
  PlayerRecord,
  PrivateDataKeyDocument,
  PublicPlayersData,
  PublicTournamentIndexData,
  RatingStateDocument,
  StaticDataFiles,
  TournamentRatingResult,
  TournamentRecord,
} from "@shared/types";
import { recalculateRatings, type TournamentWithMatches } from "./rating";

function anonymousPlayerName(playerId: string): string {
  const numericId = Number.parseInt(playerId, 10);
  const displayId = Number.isNaN(numericId)
    ? playerId
    : String(numericId).padStart(3, "0");
  return `${ANONYMOUS_DISPLAY_PREFIX}${displayId}`;
}

function publicPlayerName(player: PlayerRecord): string {
  return player["is-anonymous"]
    ? anonymousPlayerName(player["management-id"])
    : player["player-name"];
}

function latestTimestamp(values: string[]): string {
  return values.filter((value) => !!value).sort().at(-1) ?? "";
}

function finalizedTournamentBundles(
  tournaments: TournamentWithMatches[],
): TournamentWithMatches[] {
  return tournaments
    .filter(({ tournament }) => !!tournament["finalized-at"])
    .sort((left, right) => {
      const dateDifference = left.tournament["held-on"].localeCompare(right.tournament["held-on"]);
      return dateDifference || left.tournament["created-at"].localeCompare(right.tournament["created-at"]);
    });
}

function tournamentMonth(tournament: TournamentRecord): string {
  return tournament["held-on"].slice(0, 7);
}

function publicMatches(matches: MatchRecord[]): MonthlyTournamentEntry["matches"] {
  return matches
    .filter((match) => match.status === "completed")
    .map((match) => ({
      "match-id": match["match-id"],
      "player-1-id": match["player-1-management-id"],
      "player-2-id": match["player-2-management-id"],
      phase: match["round-name"] === PRELIMINARY_ROUND ? "qualifying" : "final",
      group: match["group-name"],
      round: match["round-name"],
      "match-order": match["match-order"],
      "is-forfeit": match["is-forfeit"],
    }));
}

function privateResults(matches: MatchRecord[]): Record<string, [number, number]> {
  const results: Record<string, [number, number]> = {};
  for (const match of matches) {
    const player1Score = match["player-1-score"];
    const player2Score = match["player-2-score"];
    const hasScore = match.status === "completed"
      && player1Score !== null
      && player2Score !== null;
    if (!hasScore) {
      continue;
    }
    results[match["match-id"]] = [player1Score, player2Score];
  }
  return results;
}

/** 選手名の公開マスターを生成します。匿名設定はここだけに反映します。 */
export function buildPublicPlayersData(players: PlayerRecord[]): PublicPlayersData {
  return {
    version: 1,
    "generated-at": latestTimestamp(players.map((player) => player["updated-at"])),
    players: players.map((player) => ({
      "player-id": player["management-id"],
      "public-name": publicPlayerName(player),
      "is-active": player["is-active"],
    })),
  };
}


/** 公開ランキング対象の選手だけをrating-state.jsonへ残します。内部のレート計算結果は変更しません。 */
export function buildPublicRatingStateData(
  players: PlayerRecord[],
  ratingState: RatingStateDocument,
): RatingStateDocument {
  const ratingParticipantIds = new Set(
    players
      .filter((player) => player["is-rating-participant"])
      .map((player) => player["management-id"]),
  );
  return {
    ...ratingState,
    players: Object.fromEntries(
      Object.entries(ratingState.players).filter(([playerId]) => ratingParticipantIds.has(playerId)),
    ),
  };
}

function ratingParticipantTournamentBundles(
  players: PlayerRecord[],
  tournaments: TournamentWithMatches[],
): TournamentWithMatches[] {
  const ratingParticipantIds = new Set(
    players
      .filter((player) => player["is-rating-participant"])
      .map((player) => player["management-id"]),
  );
  return tournaments.map(({ tournament, matches }) => ({
    tournament: {
      ...tournament,
      "public-ratings": (tournament["public-ratings"] ?? []).filter((rating) => {
        return ratingParticipantIds.has(rating["player-id"]);
      }),
    },
    matches,
  }));
}

/** 大会一覧から月別ファイルへ辿る軽量インデックスを生成します。 */
export function buildTournamentIndexData(
  tournaments: TournamentWithMatches[],
): PublicTournamentIndexData {
  const finalized = finalizedTournamentBundles(tournaments).toReversed();
  return {
    version: 1,
    "generated-at": latestTimestamp(finalized.map(({ tournament }) => tournament["finalized-at"])),
    tournaments: finalized.map(({ tournament }) => ({
      "tournament-id": tournament["tournament-id"],
      "tournament-name": tournament["tournament-name"],
      "created-by-uid": tournament["created-by-uid"],
      "owner-uid": tournament["owner-uid"],
      "manager-uids": tournament["manager-uids"],
      "held-on": tournament["held-on"],
      month: tournamentMonth(tournament),
      "participant-ids": [...tournament["participant-ids"]],
      "top-four": [...tournament["placement-player-ids"]],
    })),
  };
}

function buildMonthlyPublicEntry(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): MonthlyTournamentEntry {
  return {
    "tournament-name": tournament["tournament-name"],
    "held-on": tournament["held-on"],
    "created-by-uid": tournament["created-by-uid"],
    "owner-uid": tournament["owner-uid"],
    "manager-uids": tournament["manager-uids"],
    "participant-ids": [...tournament["participant-ids"]],
    "tournament-format": tournament["tournament-format"] ?? "league-and-tournament",
    "tournament-seed-player-ids": [...(tournament["tournament-seed-player-ids"] ?? [])],
    "preliminary-league-count": tournament["preliminary-league-count"],
    "preliminary-match-count": tournament["preliminary-match-count"],
    "preliminary-match-counts-by-league-size": structuredClone(
      tournament["preliminary-match-counts-by-league-size"] ?? {},
    ),
    "finals-advance-mode": tournament["finals-advance-mode"],
    "finals-advance-counts": tournament["finals-advance-counts"],
    "finals-third-place-match": tournament["finals-third-place-match"],
    "collect-bey-data": tournament["collect-bey-data"],
    "preliminary-groups": structuredClone(tournament["preliminary-groups"]),
    "group-janken-orders": structuredClone(tournament["group-janken-orders"]),
    "confirmed-preliminary-rankings": structuredClone(tournament["confirmed-preliminary-rankings"]),
    "preliminary-finalized-at": tournament["preliminary-finalized-at"],
    "placement-player-ids": [...tournament["placement-player-ids"]],
    matches: publicMatches(matches),
    ratings: [...(tournament["public-ratings"] ?? [])],
    "finalized-at": tournament["finalized-at"],
    "created-at": tournament["created-at"],
    "updated-at": tournament["updated-at"],
    revision: tournament.revision,
  };
}

/** 大会別の計算結果から、試合ごとの変動を公開用の精度へ変換します。 */
export function privateRatingChangesByMatch(
  ratingResult: TournamentRatingResult | undefined,
): Record<string, Record<string, number>> {
  const byMatch: Record<string, Record<string, number>> = {};
  if (!ratingResult) {
    return byMatch;
  }

  for (const playerRating of Object.values(ratingResult.players)) {
    for (const [matchId, change] of Object.entries(playerRating["match-rating-changes"] ?? {})) {
      const matchChanges = byMatch[matchId] ?? {};
      matchChanges[playerRating["management-id"]] = Math.round(change * 10) / 10;
      byMatch[matchId] = matchChanges;
    }
  }
  return byMatch;
}

/**
 * 月ごとに公開部分を平文、スコア・採用ベイ・運営専用設定を1つの共通鍵で暗号化します。
 * 物理ファイルは月単位ですが、復号後も大会IDごとの論理構造を維持します。
 */
export async function buildMonthlyTournamentData(
  month: string,
  bundles: TournamentWithMatches[],
  keyDocument: PrivateDataKeyDocument,
  ratingResults: Record<string, TournamentRatingResult> = {},
): Promise<MonthlyTournamentData> {
  const keyId = keyDocument["active-key-id"];
  const key = keyDocument.keys[keyId];
  if (!key) {
    throw new Error(`暗号鍵 ${keyId} が見つかりません。`);
  }

  const tournaments: MonthlyTournamentData["tournaments"] = {};
  const privateData: MonthlyTournamentPrivateData = { tournaments: {} };
  for (const { tournament, matches } of bundles) {
    tournaments[tournament["tournament-id"]] = buildMonthlyPublicEntry(tournament, matches);
    privateData.tournaments[tournament["tournament-id"]] = {
      results: privateResults(matches),
      "bey-entries": tournament["collect-bey-data"] === false
        ? {}
        : structuredClone(tournament["bey-entries"]),
      "rating-changes-by-match": privateRatingChangesByMatch(
        ratingResults[tournament["tournament-id"]],
      ),
      "grants-next-placement-rating-protection": !!tournament["grants-next-placement-rating-protection"],
    };
  }

  const generatedAt = latestTimestamp(bundles.map(({ tournament }) => tournament["updated-at"]));
  return {
    version: 1,
    month,
    "generated-at": generatedAt,
    tournaments,
    "private-data": await encryptJson(privateData, keyId, key),
  };
}

/** データ専用Hostingへ置く静的JSONを生成します。 */
export async function buildStaticDataFiles(
  players: PlayerRecord[],
  tournaments: TournamentWithMatches[],
  partsData: PartsData,
  ratingState: RatingStateDocument,
  keyDocument: PrivateDataKeyDocument,
): Promise<StaticDataFiles> {
  const publicRatingState = buildPublicRatingStateData(players, ratingState);
  const ratingCalculation = recalculateRatings(players, tournaments);
  const ratingVisibleTournaments = ratingParticipantTournamentBundles(players, tournaments);
  const finalized = finalizedTournamentBundles(ratingVisibleTournaments);
  const files: StaticDataFiles = {
    [STATIC_DATA_PATHS.players]: JSON.stringify(buildPublicPlayersData(players)),
    [STATIC_DATA_PATHS.parts]: JSON.stringify(partsData),
    [STATIC_DATA_PATHS.ratingState]: JSON.stringify(publicRatingState),
    [STATIC_DATA_PATHS.tournamentIndex]: JSON.stringify(buildTournamentIndexData(tournaments)),
  };

  const bundlesByMonth = new Map<string, TournamentWithMatches[]>();
  for (const bundle of finalized) {
    const month = tournamentMonth(bundle.tournament);
    const monthBundles = bundlesByMonth.get(month) ?? [];
    monthBundles.push(bundle);
    bundlesByMonth.set(month, monthBundles);
  }

  for (const [month, monthBundles] of bundlesByMonth) {
    const monthlyData = await buildMonthlyTournamentData(
      month,
      monthBundles,
      keyDocument,
      ratingCalculation["tournament-results"],
    );
    files[`/data/tournaments/${month}.json`] = JSON.stringify(monthlyData);
  }
  return files;
}
