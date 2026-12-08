import { PRELIMINARY_GROUPS, PRELIMINARY_ROUND } from "@shared/constants";
import type { MatchRecord, PreliminaryGroupName, TournamentRecord } from "@shared/types";

/** 予選結果を総当たり表の読み順（A-B, A-C, ...）へ並べます。 */
export function sortPreliminaryMatchesForEntry(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): MatchRecord[] {
  const groupIndexByName = new Map(
    PRELIMINARY_GROUPS.map((groupName, index) => [groupName, index]),
  );

  return matches
    .filter((match) => match["round-name"] === PRELIMINARY_ROUND)
    .sort((left, right) => {
      const leftGroupIndex = groupIndexByName.get(left["group-name"] as PreliminaryGroupName) ?? Number.MAX_SAFE_INTEGER;
      const rightGroupIndex = groupIndexByName.get(right["group-name"] as PreliminaryGroupName) ?? Number.MAX_SAFE_INTEGER;
      const groupDifference = leftGroupIndex - rightGroupIndex;
      if (groupDifference) {
        return groupDifference;
      }

      const groupName = left["group-name"] as PreliminaryGroupName;
      const playerIds = tournament["preliminary-groups"][groupName] ?? [];
      const leftIndexes = [
        playerIds.indexOf(left["player-1-management-id"]),
        playerIds.indexOf(left["player-2-management-id"]),
      ].sort((first, second) => first - second);
      const rightIndexes = [
        playerIds.indexOf(right["player-1-management-id"]),
        playerIds.indexOf(right["player-2-management-id"]),
      ].sort((first, second) => first - second);

      const firstPlayerDifference = leftIndexes[0] - rightIndexes[0];
      if (firstPlayerDifference) {
        return firstPlayerDifference;
      }
      const secondPlayerDifference = leftIndexes[1] - rightIndexes[1];
      if (secondPlayerDifference) {
        return secondPlayerDifference;
      }
      return left["match-order"] - right["match-order"];
    });
}

/** 予選は表順、決勝は生成順で、結果入力画面の並びを返します。 */
export function sortMatchesForResultEntry(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): MatchRecord[] {
  const preliminaryMatches = sortPreliminaryMatchesForEntry(tournament, matches);
  const finalsMatches = matches
    .filter((match) => match["round-name"] !== PRELIMINARY_ROUND)
    .sort((left, right) => left["match-order"] - right["match-order"]);
  return [...preliminaryMatches, ...finalsMatches];
}

/** 保存済み試合の次に入力する未入力試合を返します。 */
export function nextPendingResultMatch(
  tournament: TournamentRecord,
  matches: MatchRecord[],
  afterMatchId = "",
): MatchRecord | null {
  const orderedMatches = sortMatchesForResultEntry(tournament, matches);
  const afterMatchIndex = orderedMatches.findIndex((match) => {
    return match["match-id"] === afterMatchId;
  });
  const hasAfterMatch = afterMatchIndex >= 0;
  const nextMatches = hasAfterMatch
    ? orderedMatches.slice(afterMatchIndex + 1)
    : orderedMatches;
  return nextMatches.find((match) => match.status === "pending")
    ?? orderedMatches.find((match) => match.status === "pending")
    ?? null;
}
