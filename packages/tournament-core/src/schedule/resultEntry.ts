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

  const playerIndexesByGroup = new Map<PreliminaryGroupName, Map<string, number>>();
  function indexesFor(groupName: PreliminaryGroupName): Map<string, number> {
    const existing = playerIndexesByGroup.get(groupName);
    if (existing) return existing;
    const indexes = new Map<string, number>();
    const playerIds = tournament["preliminary-groups"][groupName] ?? [];
    playerIds.forEach((id, index) => {
      // 旧データで重複していても、indexOfと同じく最初の枠を優先します。
      if (!indexes.has(id)) indexes.set(id, index);
    });
    playerIndexesByGroup.set(groupName, indexes);
    return indexes;
  }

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
      const indexes = indexesFor(groupName);
      const leftIndexes = [
        indexes.get(left["player-1-management-id"]) ?? -1,
        indexes.get(left["player-2-management-id"]) ?? -1,
      ].sort((first, second) => first - second);
      const rightIndexes = [
        indexes.get(right["player-1-management-id"]) ?? -1,
        indexes.get(right["player-2-management-id"]) ?? -1,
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

/** 表示順のまま保存位置の次から探し、末尾に着いたら先頭へ戻ります。 */
export function nextPendingInResultOrder(
  orderedMatches: readonly MatchRecord[],
  afterMatchIndex: number,
): MatchRecord | null {
  const start = afterMatchIndex >= 0 && afterMatchIndex < orderedMatches.length ? afterMatchIndex + 1 : 0;
  for (let index = start; index < orderedMatches.length; index += 1) {
    const match = orderedMatches[index];
    if (match.status === "pending") return match;
  }
  for (let index = 0; index < start; index += 1) {
    const match = orderedMatches[index];
    if (match.status === "pending") return match;
  }
  return null;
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
  return nextPendingInResultOrder(orderedMatches, afterMatchIndex);
}
