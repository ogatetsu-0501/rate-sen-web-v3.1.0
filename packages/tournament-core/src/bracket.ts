import {
  FINAL_ROUND,
  PRELIMINARY_GROUPS,
  QUARTERFINAL_ROUND,
  SEMIFINAL_ROUND,
  THIRD_PLACE_ROUND,
  ZERO_ROUND,
} from "@shared/constants";
import type {
  MatchRecord,
  PreliminaryGroupName,
  RoundName,
  ScheduledMatch,
  TournamentRecord,
} from "@shared/types";

interface RoundResolution {
  winners: Array<string | null>;
  losers: Array<string | null>;
  "next-match": ScheduledMatch | null;
}

function playerAt(playerIds: string[], index: number): string | null {
  return playerIds[index] ?? null;
}

function completedMatch(
  matches: MatchRecord[],
  roundName: RoundName,
  player1Id: string,
  player2Id: string,
): MatchRecord | null {
  const expectedPair = [player1Id, player2Id].sort().join(":");
  const candidates = matches.filter((match) => {
    const actualPair = [
      match["player-1-management-id"],
      match["player-2-management-id"],
    ].sort().join(":");
    return match["round-name"] === roundName
      && match.status === "completed"
      && actualPair === expectedPair;
  });
  if (candidates.length > 1) {
    throw new Error(`${roundName}の同じ対戦カードが複数登録されています。`);
  }
  return candidates.at(0) ?? null;
}

function winnerId(match: MatchRecord): string {
  const player1Score = match["player-1-score"] ?? 0;
  const player2Score = match["player-2-score"] ?? 0;
  return player1Score > player2Score
    ? match["player-1-management-id"]
    : match["player-2-management-id"];
}

function loserId(match: MatchRecord): string {
  const winner = winnerId(match);
  return winner === match["player-1-management-id"]
    ? match["player-2-management-id"]
    : match["player-1-management-id"];
}

function resolveRound(
  matches: MatchRecord[],
  roundName: RoundName,
  matchups: Array<[string | null, string | null]>,
): RoundResolution {
  const winners: Array<string | null> = [];
  const losers: Array<string | null> = [];
  let nextMatch: ScheduledMatch | null = null;

  for (const [player1Id, player2Id] of matchups) {
    if (!player1Id || !player2Id) {
      winners.push(player1Id || player2Id);
      losers.push(null);
      continue;
    }

    const registeredMatch = completedMatch(
      matches,
      roundName,
      player1Id,
      player2Id,
    );
    if (registeredMatch) {
      winners.push(winnerId(registeredMatch));
      losers.push(loserId(registeredMatch));
      continue;
    }

    winners.push(null);
    losers.push(null);
    if (!nextMatch) {
      nextMatch = {
        "player-1-management-id": player1Id,
        "player-2-management-id": player2Id,
        "round-name": roundName,
        "group-name": "",
        "match-order": 0,
      };
    }
  }

  return { winners, losers, "next-match": nextMatch };
}

function requirePlayers(
  playerIds: Array<string | null>,
  roundName: string,
): string[] {
  if (playerIds.some((playerId) => !playerId)) {
    throw new Error(
      `${roundName}へ進む選手を確定できません。登録済み結果を確認してください。`,
    );
  }
  return playerIds.filter((playerId): playerId is string => !!playerId);
}

function nextMatchAfterQuarterfinals(
  matches: MatchRecord[],
  quarterfinalMatchups: Array<[string | null, string | null]>,
): ScheduledMatch | null {
  const quarterfinals = resolveRound(
    matches,
    QUARTERFINAL_ROUND,
    quarterfinalMatchups,
  );
  if (quarterfinals["next-match"]) {
    return quarterfinals["next-match"];
  }

  const quarterfinalWinners = requirePlayers(quarterfinals.winners, SEMIFINAL_ROUND);
  const semifinalMatchups: Array<[string, string]> = [
    [quarterfinalWinners[0], quarterfinalWinners[1]],
    [quarterfinalWinners[2], quarterfinalWinners[3]],
  ];
  const semifinals = resolveRound(matches, SEMIFINAL_ROUND, semifinalMatchups);
  if (semifinals["next-match"]) {
    return semifinals["next-match"];
  }

  const semifinalWinners = requirePlayers(semifinals.winners, FINAL_ROUND);
  const semifinalLosers = requirePlayers(semifinals.losers, THIRD_PLACE_ROUND);
  const thirdPlace = resolveRound(
    matches,
    THIRD_PLACE_ROUND,
    [[semifinalLosers[0], semifinalLosers[1]]],
  );
  if (thirdPlace["next-match"]) {
    return thirdPlace["next-match"];
  }

  return resolveRound(
    matches,
    FINAL_ROUND,
    [[semifinalWinners[0], semifinalWinners[1]]],
  )["next-match"];
}

function rankingsFor(
  tournament: TournamentRecord,
  groupName: PreliminaryGroupName,
): string[] {
  return tournament["confirmed-preliminary-rankings"][groupName] ?? [];
}

function singleLeagueQuarterfinals(
  tournament: TournamentRecord,
): Array<[string | null, string | null]> {
  const playerIds = rankingsFor(tournament, PRELIMINARY_GROUPS[0]);
  return [
    [playerAt(playerIds, 0), playerAt(playerIds, 7)],
    [playerAt(playerIds, 3), playerAt(playerIds, 4)],
    [playerAt(playerIds, 2), playerAt(playerIds, 5)],
    [playerAt(playerIds, 1), playerAt(playerIds, 6)],
  ];
}

function twoLeagueQuarterfinals(
  tournament: TournamentRecord,
): Array<[string | null, string | null]> {
  const groupA = rankingsFor(tournament, PRELIMINARY_GROUPS[0]);
  const groupB = rankingsFor(tournament, PRELIMINARY_GROUPS[1]);
  return [
    [playerAt(groupA, 0), playerAt(groupB, 3)],
    [playerAt(groupA, 3), playerAt(groupB, 0)],
    [playerAt(groupA, 2), playerAt(groupB, 1)],
    [playerAt(groupA, 1), playerAt(groupB, 2)],
  ];
}

function nextThreeLeagueMatch(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): ScheduledMatch | null {
  const groupA = rankingsFor(tournament, PRELIMINARY_GROUPS[0]);
  const groupB = rankingsFor(tournament, PRELIMINARY_GROUPS[1]);
  const groupC = rankingsFor(tournament, PRELIMINARY_GROUPS[2]);
  const hasRequiredRankings = groupA.length >= 5
    && groupB.length >= 3
    && groupC.length >= 3;
  if (!hasRequiredRankings) {
    throw new Error(
      "3リーグ決勝に必要なAリーグ上位5名と、B・Cリーグ上位3名が不足しています。",
    );
  }

  const zeroRound = resolveRound(matches, ZERO_ROUND, [
    [groupB[2], groupC[2]],
    [playerAt(groupA, 5), groupB[0]],
    [groupA[4], groupC[0]],
    [groupC[1], groupB[1]],
  ]);
  if (zeroRound["next-match"]) {
    return zeroRound["next-match"];
  }
  const zeroRoundWinners = requirePlayers(zeroRound.winners, QUARTERFINAL_ROUND);
  return nextMatchAfterQuarterfinals(matches, [
    [groupA[0], zeroRoundWinners[0]],
    [groupA[3], zeroRoundWinners[1]],
    [groupA[2], zeroRoundWinners[2]],
    [groupA[1], zeroRoundWinners[3]],
  ]);
}

/** 予選確定後、決勝トーナメントの次カードを返します。 */
export function nextFinalsMatch(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): ScheduledMatch | null {
  if (!tournament["preliminary-finalized-at"]) {
    return null;
  }
  const leagueCount = Object.values(tournament["preliminary-groups"])
    .filter((playerIds) => !!playerIds?.length).length;
  if (leagueCount === 1) {
    return nextMatchAfterQuarterfinals(matches, singleLeagueQuarterfinals(tournament));
  }
  if (leagueCount === 2) {
    return nextMatchAfterQuarterfinals(matches, twoLeagueQuarterfinals(tournament));
  }
  if (leagueCount === 3) {
    return nextThreeLeagueMatch(tournament, matches);
  }
  throw new Error("予選リーグ数が決勝トーナメントの規則と一致しません。");
}

/** 決勝・3位決定戦の結果から1〜4位を返します。 */
export function derivePlacements(matches: MatchRecord[]): string[] {
  const finalMatch = matches.find((match) => {
    return match["round-name"] === FINAL_ROUND && match.status === "completed";
  });
  const thirdPlaceMatch = matches.find((match) => {
    return match["round-name"] === THIRD_PLACE_ROUND && match.status === "completed";
  });
  if (!finalMatch || !thirdPlaceMatch) {
    return [];
  }
  return [
    winnerId(finalMatch),
    loserId(finalMatch),
    winnerId(thirdPlaceMatch),
    loserId(thirdPlaceMatch),
  ];
}
