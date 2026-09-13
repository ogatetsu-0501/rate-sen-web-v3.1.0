import {
  MAX_MATCH_SCORE,
  MAX_TOURNAMENT_ONLY_PARTICIPANTS,
  MIN_PARTICIPANTS,
} from "@shared/constants";
import type { MatchRecord, PlayerRecord, TournamentRecord } from "@shared/types";
import {
  availablePreliminaryMatchCounts,
  leagueCapacitiesFor,
  preliminaryLeagueSizeKey,
} from "./league";

/** 選手マスター入力を検証します。 */
export function validatePlayer(
  player: PlayerRecord,
  players: PlayerRecord[],
): void {
  if (!player["management-id"]) {
    throw new Error("識別IDを採番できませんでした。");
  }
  if (!player["player-name"].trim()) {
    throw new Error("ユーザー名を入力してください。");
  }
  const loginId = player["login-id"].trim();
  const hasInvalidLoginId = !!loginId && !/^[A-Za-z0-9._-]+$/.test(loginId);
  if (hasInvalidLoginId) {
    throw new Error("ログインIDは半角英数字と . _ - だけで入力してください。");
  }
  const hasDuplicateLoginId = !!loginId && players.some((candidate) => {
    return candidate["management-id"] !== player["management-id"]
      && candidate["login-id"].toLowerCase() === loginId.toLowerCase();
  });
  if (hasDuplicateLoginId) {
    throw new Error("同じログインIDがすでに登録されています。");
  }
}

/** 0〜10の整数かつ同点ではない結果を検証します。 */
export function validateCompletedMatch(match: MatchRecord): void {
  const player1Score = match["player-1-score"];
  const player2Score = match["player-2-score"];
  if (player1Score === null || player2Score === null) {
    throw new Error("両選手のスコアを入力してください。");
  }
  const hasInvalidInteger = !Number.isInteger(player1Score) || !Number.isInteger(player2Score);
  if (hasInvalidInteger) {
    throw new Error("スコアは整数で入力してください。");
  }
  const isOutOfRange = player1Score < 0
    || player2Score < 0
    || player1Score > MAX_MATCH_SCORE
    || player2Score > MAX_MATCH_SCORE;
  if (isOutOfRange) {
    throw new Error(`スコアは0〜${MAX_MATCH_SCORE}で入力してください。`);
  }
  if (player1Score === player2Score) {
    throw new Error("同点の試合は登録できません。");
  }
}

/** 大会作成時の基本項目を検証します。 */
export function validateTournament(tournament: TournamentRecord): void {
  if (!tournament["tournament-name"].trim()) {
    throw new Error("大会名を入力してください。");
  }
  const heldOnPattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!heldOnPattern.test(tournament["held-on"])) {
    throw new Error("開催日はYYYY-MM-DD形式で入力してください。");
  }
  const participantCount = tournament["participant-ids"].length;
  const isTooFew = participantCount < MIN_PARTICIPANTS;
  if (isTooFew) {
    throw new Error(`大会参加者は${MIN_PARTICIPANTS}名以上にしてください。`);
  }

  const tournamentFormat = tournament["tournament-format"] ?? "league-and-tournament";
  const isTournamentOnly = tournamentFormat === "tournament-only";
  const isLeagueOnly = tournamentFormat === "league-only";

  if (isTournamentOnly) {
    const isTooManyTournamentParticipants = participantCount > MAX_TOURNAMENT_ONLY_PARTICIPANTS;
    if (isTooManyTournamentParticipants) {
      throw new Error(`トーナメントのみの大会は${MAX_TOURNAMENT_ONLY_PARTICIPANTS}名以下にしてください。`);
    }
    const seedPlayerIds = tournament["tournament-seed-player-ids"] ?? [];
    const hasInvalidSeeds = seedPlayerIds.length !== participantCount
      || new Set(seedPlayerIds).size !== participantCount
      || tournament["participant-ids"].some((playerId) => !seedPlayerIds.includes(playerId));
    if (hasInvalidSeeds) {
      throw new Error("トーナメントのシード配置を参加者全員分設定してください。");
    }
    return;
  }

  if (isLeagueOnly && tournament["preliminary-league-count"] !== 1) {
    throw new Error("総当たりのみの大会は1リーグで開催してください。");
  }

  const capacities = leagueCapacitiesFor(
    participantCount,
    tournament["preliminary-league-count"],
  );
  const uniqueCapacities = [...new Set(capacities)];
  for (const capacity of uniqueCapacities) {
    const availableMatchCounts = availablePreliminaryMatchCounts(capacity, 1);
    const sizeKey = preliminaryLeagueSizeKey(capacity);
    const configuredMatchCount = tournament["preliminary-match-counts-by-league-size"]?.[sizeKey]
      ?? tournament["preliminary-match-count"];
    if (!availableMatchCounts.includes(configuredMatchCount)) {
      throw new Error(`${capacity}人リーグでは、指定した予選試合数を全員同数にできません。`);
    }
  }
  const hasInvalidFinalsMode = tournament["preliminary-league-count"] === 1
    && tournament["finals-advance-mode"] !== "standard";
  if (hasInvalidFinalsMode) {
    throw new Error("1リーグでは通常の決勝進出方式を使用してください。");
  }
}

/** 0001形式の次管理名を返します。 */
export function nextManagementId(players: PlayerRecord[]): string {
  const largestId = players.reduce((largest, player) => {
    const numericId = Number.parseInt(player["management-id"], 10);
    return Number.isNaN(numericId) ? largest : Math.max(largest, numericId);
  }, 0);
  return String(largestId + 1).padStart(4, "0");
}
