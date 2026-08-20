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

interface QuarterfinalResolution {
  matchups: Array<[string | null, string | null]>;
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

/** 空欄はBYEとして自動進出させ、実対戦だけ次カードとして返します。 */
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

    const registeredMatch = completedMatch(matches, roundName, player1Id, player2Id);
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
    [playerAt(playerIds, 1), playerAt(playerIds, 6)],
    [playerAt(playerIds, 2), playerAt(playerIds, 5)],
  ];
}

function twoLeagueStandardQuarterfinals(
  tournament: TournamentRecord,
): Array<[string | null, string | null]> {
  const groupA = rankingsFor(tournament, PRELIMINARY_GROUPS[0]);
  const groupB = rankingsFor(tournament, PRELIMINARY_GROUPS[1]);
  const seeds: Array<string | null> = groupA.slice(0, 6);

  for (const playerId of groupB) {
    if (seeds.length >= 8) {
      break;
    }
    seeds.push(playerId);
  }
  while (seeds.length < 8) {
    seeds.push(null);
  }

  return [
    [seeds[0], seeds[7]],
    [seeds[3], seeds[4]],
    [seeds[1], seeds[6]],
    [seeds[2], seeds[5]],
  ];
}

function twoLeagueBalancedQuarterfinals(
  tournament: TournamentRecord,
): Array<[string | null, string | null]> {
  const groupA = rankingsFor(tournament, PRELIMINARY_GROUPS[0]);
  const groupB = rankingsFor(tournament, PRELIMINARY_GROUPS[1]);
  return [
    [playerAt(groupA, 0), playerAt(groupB, 3)],
    [playerAt(groupA, 3), playerAt(groupB, 0)],
    [playerAt(groupA, 1), playerAt(groupB, 2)],
    [playerAt(groupA, 2), playerAt(groupB, 1)],
  ];
}

function threeLeagueQuarterfinals(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): QuarterfinalResolution {
  const groupA = rankingsFor(tournament, PRELIMINARY_GROUPS[0]);
  const groupB = rankingsFor(tournament, PRELIMINARY_GROUPS[1]);
  const groupC = rankingsFor(tournament, PRELIMINARY_GROUPS[2]);

  if (tournament["finals-advance-mode"] === "balanced") {
    const zeroRound = resolveRound(matches, ZERO_ROUND, [
      [playerAt(groupC, 2), playerAt(groupB, 2)],
    ]);
    if (zeroRound["next-match"]) {
      return { matchups: [], "next-match": zeroRound["next-match"] };
    }
    return {
      matchups: [
        [playerAt(groupA, 0), zeroRound.winners[0]],
        [playerAt(groupB, 1), playerAt(groupA, 1)],
        [playerAt(groupC, 0), playerAt(groupA, 2)],
        [playerAt(groupC, 1), playerAt(groupB, 0)],
      ],
      "next-match": null,
    };
  }

  const zeroRound = resolveRound(matches, ZERO_ROUND, [
    [playerAt(groupB, 2), playerAt(groupC, 2)],
    [playerAt(groupA, 5), playerAt(groupB, 0)],
    [playerAt(groupA, 4), playerAt(groupC, 0)],
    [playerAt(groupC, 1), playerAt(groupB, 1)],
  ]);
  if (zeroRound["next-match"]) {
    return { matchups: [], "next-match": zeroRound["next-match"] };
  }
  return {
    matchups: [
      [playerAt(groupA, 0), zeroRound.winners[0]],
      [playerAt(groupA, 3), zeroRound.winners[1]],
      [playerAt(groupA, 2), zeroRound.winners[2]],
      [playerAt(groupA, 1), zeroRound.winners[3]],
    ],
    "next-match": null,
  };
}

function quarterfinalResolution(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): QuarterfinalResolution {
  const leagueCount = tournament["preliminary-league-count"];
  if (leagueCount === 1) {
    return { matchups: singleLeagueQuarterfinals(tournament), "next-match": null };
  }
  if (leagueCount === 2) {
    const matchups = tournament["finals-advance-mode"] === "balanced"
      ? twoLeagueBalancedQuarterfinals(tournament)
      : twoLeagueStandardQuarterfinals(tournament);
    return { matchups, "next-match": null };
  }
  return threeLeagueQuarterfinals(tournament, matches);
}

function resolveFinalRounds(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): {
  "next-match": ScheduledMatch | null;
  placements: string[];
} {
  const quarterfinals = quarterfinalResolution(tournament, matches);
  if (quarterfinals["next-match"]) {
    return { "next-match": quarterfinals["next-match"], placements: [] };
  }

  const quarterfinalResult = resolveRound(matches, QUARTERFINAL_ROUND, quarterfinals.matchups);
  if (quarterfinalResult["next-match"]) {
    return { "next-match": quarterfinalResult["next-match"], placements: [] };
  }

  const semifinalResult = resolveRound(matches, SEMIFINAL_ROUND, [
    [quarterfinalResult.winners[0], quarterfinalResult.winners[1]],
    [quarterfinalResult.winners[2], quarterfinalResult.winners[3]],
  ]);
  if (semifinalResult["next-match"]) {
    return { "next-match": semifinalResult["next-match"], placements: [] };
  }

  const thirdPlaceResult = resolveRound(matches, THIRD_PLACE_ROUND, [[
    semifinalResult.losers[0],
    semifinalResult.losers[1],
  ]]);
  if (thirdPlaceResult["next-match"]) {
    return { "next-match": thirdPlaceResult["next-match"], placements: [] };
  }

  const finalResult = resolveRound(matches, FINAL_ROUND, [[
    semifinalResult.winners[0],
    semifinalResult.winners[1],
  ]]);
  if (finalResult["next-match"]) {
    return { "next-match": finalResult["next-match"], placements: [] };
  }

  const placements = [
    finalResult.winners[0],
    finalResult.losers[0],
    thirdPlaceResult.winners[0],
    thirdPlaceResult.losers[0],
  ].filter((playerId): playerId is string => !!playerId);
  return { "next-match": null, placements: [...new Set(placements)] };
}

/** 予選確定後、決勝トーナメントの次カードを返します。空欄はBYEとして進めます。 */
export function nextFinalsMatch(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): ScheduledMatch | null {
  if (!tournament["preliminary-finalized-at"]) {
    return null;
  }
  return resolveFinalRounds(tournament, matches)["next-match"];
}

/** 決勝トーナメントの結果とBYEから、存在する範囲の1〜4位を返します。 */
export function derivePlacements(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): string[] {
  if (!tournament["preliminary-finalized-at"]) {
    return [];
  }
  return resolveFinalRounds(tournament, matches).placements;
}
