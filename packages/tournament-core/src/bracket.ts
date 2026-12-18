import {
  FINAL_ROUND,
  PRELIMINARY_GROUPS,
  QUARTERFINAL_ROUND,
  ROUND_OF_16,
  ROUND_OF_32,
  SEMIFINAL_ROUND,
  THIRD_PLACE_ROUND,
  ZERO_ROUND,
} from "@shared/constants";
import type {
  FinalRoundName,
  MatchRecord,
  PreliminaryGroupName,
  RoundName,
  ScheduledMatch,
  TournamentFormat,
  TournamentRecord,
} from "@shared/types";
import { customFinalsSeedLabels, hasCustomFinalsAdvanceCounts } from "./finalsSettings";

interface RoundResolution {
  winners: Array<string | null>;
  losers: Array<string | null>;
  "next-match": ScheduledMatch | null;
}

interface QuarterfinalResolution {
  matchups: Array<[string | null, string | null]>;
  "next-match": ScheduledMatch | null;
}

interface FinalsResolution {
  "next-match": ScheduledMatch | null;
  placements: string[];
}

function playerAt(playerIds: string[], index: number): string | null {
  return playerIds[index] ?? null;
}

/** 旧データは従来どおり「総当たり＋トーナメント」として扱います。 */
export function tournamentFormatOf(tournament: TournamentRecord): TournamentFormat {
  return tournament["tournament-format"] ?? "league-and-tournament";
}

export function tournamentHasPreliminary(tournament: TournamentRecord): boolean {
  return tournamentFormatOf(tournament) !== "tournament-only";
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
    [playerAt(playerIds, 0), null],
    [playerAt(playerIds, 3), null],
    [playerAt(playerIds, 2), null],
    [playerAt(playerIds, 1), null],
  ];
}

function twoLeagueStandardQuarterfinals(
  tournament: TournamentRecord,
): Array<[string | null, string | null]> {
  const groupA = rankingsFor(tournament, PRELIMINARY_GROUPS[0]);
  const groupB = rankingsFor(tournament, PRELIMINARY_GROUPS[1]);
  return [
    [playerAt(groupA, 0), playerAt(groupB, 2)],
    [playerAt(groupA, 3), playerAt(groupA, 4)],
    [playerAt(groupA, 2), playerAt(groupB, 0)],
    [playerAt(groupA, 1), playerAt(groupB, 1)],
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

/** 進出人数が既定の大会では、必要な0回戦やBYEを含む従来の固定組み合わせで決勝を進めます。 */
function resolvePreliminaryFinals(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): FinalsResolution {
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

  // 3位決定戦を行わない大会では準決勝敗者の順位を確定しません。
  let thirdPlaceIds: Array<string | null> = [];
  if (tournament["finals-third-place-match"] !== false) {
    const thirdPlaceResult = resolveRound(matches, THIRD_PLACE_ROUND, [[
      semifinalResult.losers[0],
      semifinalResult.losers[1],
    ]]);
    if (thirdPlaceResult["next-match"]) {
      return { "next-match": thirdPlaceResult["next-match"], placements: [] };
    }
    thirdPlaceIds = [thirdPlaceResult.winners[0], thirdPlaceResult.losers[0]];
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
    ...thirdPlaceIds,
  ].filter((playerId): playerId is string => !!playerId);
  return { "next-match": null, placements: [...new Set(placements)] };
}

function nextPowerOfTwo(value: number): number {
  let size = 2;
  while (size < value) {
    size *= 2;
  }
  return size;
}

/**
 * 1位と2位を反対側、1〜4位を別々の山へ置く標準的なシード順です。
 * 例: 8枠なら 1-8 / 4-5 / 2-7 / 3-6 になります。
 */
function standardSeedSlotOrder(bracketSize: number): number[] {
  let seedOrder = [1, 2];
  for (let size = 4; size <= bracketSize; size *= 2) {
    seedOrder = seedOrder.flatMap((seed) => [seed, size + 1 - seed]);
  }
  return seedOrder;
}

function pairValues(values: Array<string | null>): Array<[string | null, string | null]> {
  const pairs: Array<[string | null, string | null]> = [];
  for (let index = 0; index < values.length; index += 2) {
    pairs.push([values[index] ?? null, values[index + 1] ?? null]);
  }
  return pairs;
}

function eliminationRoundNames(bracketSize: number): FinalRoundName[] {
  if (bracketSize >= 32) {
    return [ROUND_OF_32, ROUND_OF_16, QUARTERFINAL_ROUND, SEMIFINAL_ROUND];
  }
  if (bracketSize >= 16) {
    return [ROUND_OF_16, QUARTERFINAL_ROUND, SEMIFINAL_ROUND];
  }
  if (bracketSize >= 8) {
    return [QUARTERFINAL_ROUND, SEMIFINAL_ROUND];
  }
  if (bracketSize >= 4) {
    return [SEMIFINAL_ROUND];
  }
  return [];
}

function tournamentOnlySeedIds(tournament: TournamentRecord): string[] {
  const storedSeedIds = tournament["tournament-seed-player-ids"] ?? [];
  const participantIds = tournament["participant-ids"];
  const isStoredSeedValid = storedSeedIds.length === participantIds.length
    && new Set(storedSeedIds).size === participantIds.length
    && participantIds.every((playerId) => storedSeedIds.includes(playerId));
  return isStoredSeedValid ? storedSeedIds : participantIds;
}

/** 2〜32人のレートシード式シングルエリミネーションを解決します。 */
function resolveSeededTournament(
  seedIds: string[],
  matches: MatchRecord[],
  hasThirdPlaceMatch: boolean,
): FinalsResolution {
  const bracketSize = nextPowerOfTwo(seedIds.length);
  const seedSlotOrder = standardSeedSlotOrder(bracketSize);
  const initialSlots = seedSlotOrder.map((seedNumber) => {
    return seedIds[seedNumber - 1] ?? null;
  });

  let matchups = pairValues(initialSlots);
  let semifinalLosers: Array<string | null> = [];

  for (const roundName of eliminationRoundNames(bracketSize)) {
    const roundResult = resolveRound(matches, roundName, matchups);
    if (roundResult["next-match"]) {
      return { "next-match": roundResult["next-match"], placements: [] };
    }
    if (roundName === SEMIFINAL_ROUND) {
      semifinalLosers = roundResult.losers;
    }
    matchups = pairValues(roundResult.winners);
  }

  // 2人大会では初期カードがそのまま決勝になります。
  const semifinalLoserIds = semifinalLosers.filter(
    (playerId): playerId is string => !!playerId,
  );

  let thirdPlaceIds: string[] = [];
  if (semifinalLoserIds.length >= 2 && hasThirdPlaceMatch) {
    const thirdPlaceResult = resolveRound(matches, THIRD_PLACE_ROUND, [[
      semifinalLoserIds[0],
      semifinalLoserIds[1],
    ]]);
    if (thirdPlaceResult["next-match"]) {
      return { "next-match": thirdPlaceResult["next-match"], placements: [] };
    }
    thirdPlaceIds = [thirdPlaceResult.winners[0], thirdPlaceResult.losers[0]]
      .filter((playerId): playerId is string => !!playerId);
  } else if (semifinalLoserIds.length === 1 && hasThirdPlaceMatch) {
    // 3人大会では片側がBYEなので、唯一の準決勝敗者を3位とします。
    thirdPlaceIds = [semifinalLoserIds[0]];
  }

  const finalResult = resolveRound(matches, FINAL_ROUND, matchups);
  if (finalResult["next-match"]) {
    return { "next-match": finalResult["next-match"], placements: [] };
  }

  const placements = [
    finalResult.winners[0],
    finalResult.losers[0],
    ...thirdPlaceIds,
  ].filter((playerId): playerId is string => !!playerId);
  return { "next-match": null, placements: [...new Set(placements)] };
}

/** 予選からの独自進出枠にも、シード式の決勝処理を適用します。 */
function resolveTournamentFinals(tournament: TournamentRecord, matches: MatchRecord[]): FinalsResolution {
  const format = tournamentFormatOf(tournament);
  if (format === "tournament-only") {
    return resolveSeededTournament(
      tournamentOnlySeedIds(tournament),
      matches,
      tournament["finals-third-place-match"] !== false,
    );
  }
  if (hasCustomFinalsAdvanceCounts(tournament)) {
    const seedIds = customFinalsSeedLabels(tournament).map((label) => {
      const group = label[0] as (typeof PRELIMINARY_GROUPS)[number];
      const rank = Number(label.slice(1)) - 1;
      return rankingsFor(tournament, group)[rank] ?? "";
    }).filter((playerId) => !!playerId);
    return resolveSeededTournament(
      seedIds,
      matches,
      tournament["finals-third-place-match"] !== false,
    );
  }
  return resolvePreliminaryFinals(tournament, matches);
}

function leagueOnlyPlacements(tournament: TournamentRecord): string[] {
  const rankings = rankingsFor(tournament, PRELIMINARY_GROUPS[0]);
  return rankings.slice(0, Math.min(4, tournament["participant-ids"].length));
}

/** 次に入力すべきトーナメントカードを返します。リーグのみ大会では常にnullです。 */
export function nextFinalsMatch(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): ScheduledMatch | null {
  const tournamentFormat = tournamentFormatOf(tournament);
  if (tournamentFormat === "league-only") {
    return null;
  }
  if (tournamentFormat === "tournament-only") {
    return resolveTournamentFinals(tournament, matches)["next-match"];
  }
  if (!tournament["preliminary-finalized-at"]) {
    return null;
  }
  return resolveTournamentFinals(tournament, matches)["next-match"];
}

/** 大会形式ごとに、確定可能な1〜4位を返します。 */
export function derivePlacements(
  tournament: TournamentRecord,
  matches: MatchRecord[],
): string[] {
  const tournamentFormat = tournamentFormatOf(tournament);
  if (tournamentFormat === "tournament-only") {
    return resolveTournamentFinals(tournament, matches).placements;
  }
  if (!tournament["preliminary-finalized-at"]) {
    return [];
  }
  if (tournamentFormat === "league-only") {
    return leagueOnlyPlacements(tournament);
  }
  return resolveTournamentFinals(tournament, matches).placements;
}
