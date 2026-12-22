import { INITIAL_RATING, MAX_TOURNAMENT_ONLY_PARTICIPANTS, MIN_PARTICIPANTS } from "@shared/constants";
import type { RatingState } from "@shared/types";
import { seedTournamentPlayers } from "./league";
import { createInitialRatingState } from "./glicko2";

/** 参加者を収容する最小の2のべき乗。 */
export function tournamentBracketSize(participantCount: number): number {
  return 2 ** Math.ceil(Math.log2(Math.max(participantCount, 2)));
}

/** 1位と2位を反対側、1〜4位を別々の山に置く標準シード順。 */
export function standardTournamentSeedSlotOrder(bracketSize: number): number[] {
  let seedOrder = [1, 2];
  for (let size = 4; size <= bracketSize; size *= 2) {
    seedOrder = seedOrder.flatMap((seed) => [seed, size + 1 - seed]);
  }
  return seedOrder;
}

interface RatingPriorityBracket {
  seedPlayerIds: string[];
  slots: Array<string | null>;
}

function effectiveRating(state?: RatingState): number {
  const rating = state?.rating ?? INITIAL_RATING;
  return Number.isFinite(rating) ? Math.max(INITIAL_RATING, rating) : INITIAL_RATING;
}

/** 1500以下を同順位として抽選した後、自然な空き枠を優先度順に配分する。 */
export function buildRatingPriorityBracket(
  participantIds: string[],
  currentStates: Record<string, RatingState>,
  seedText: string,
): RatingPriorityBracket {
  const participantCount = participantIds.length;
  if (participantCount < MIN_PARTICIPANTS || participantCount > MAX_TOURNAMENT_ONLY_PARTICIPANTS
    || new Set(participantIds).size !== participantCount || participantIds.some(id => !id)) {
    throw new Error("トーナメントの参加者を確認してください。");
  }
  const normalizedStates = Object.fromEntries(participantIds.map(playerId => [
    playerId, { ...(currentStates[playerId] ?? createInitialRatingState()), rating: effectiveRating(currentStates[playerId]) },
  ]));
  const seedPlayerIds = seedTournamentPlayers(participantIds, normalizedStates, seedText);
  const advantages = seedPlayerIds.map(id => {
    return {
      id,
      advantage: normalizedStates[id].rating - INITIAL_RATING,
      waivers: 0,
    };
  });
  const bracketSize = tournamentBracketSize(participantCount);
  let vacancies = bracketSize - participantCount;
  while (vacancies > 0) {
    const candidate = advantages
      .filter(player => player.waivers < 2 && (player.advantage > 0 || player.waivers === 0)
        && 2 ** player.waivers <= vacancies)
      .sort((left, right) =>
        right.advantage / (2 ** right.waivers) - left.advantage / (2 ** left.waivers)
        || left.waivers - right.waivers
        || right.advantage - left.advantage)[0];
    if (!candidate) throw new Error("不戦勝枠を配置できませんでした。");
    vacancies -= 2 ** candidate.waivers;
    candidate.waivers += 1;
  }

  const seedOrder = standardTournamentSeedSlotOrder(bracketSize);
  // 最初にシード選手の周囲を確保する。2回免除なら4枠中3枠を空ける。
  const slots: Array<string | null> = Array(bracketSize).fill(null);
  const reserved = new Set<number>();
  for (const [rankIndex, player] of advantages.entries()) {
    if (player.waivers === 0) continue;
    const preferredSlot = seedOrder.indexOf(rankIndex + 1);
    const span = 2 ** player.waivers;
    const start = Math.floor(preferredSlot / span) * span;
    for (let index = start; index < start + span; index += 1) {
      if (reserved.has(index)) throw new Error("シードの配置が競合しました。");
      reserved.add(index);
    }
    slots[preferredSlot] = player.id;
  }

  // シードによって移動した対戦枠を標準シード順の強い山から補い、
  // 残りの選手を上位対下位にする。1500以下の順序は前段で既に均等抽選済み。
  const pairs: Array<{ strong: number; weak: number }> = [];
  for (let i = 0; i < bracketSize; i += 2) {
    if (reserved.has(i) || reserved.has(i + 1)) continue;
    pairs.push(seedOrder[i] < seedOrder[i + 1] ? { strong: i, weak: i + 1 } : { strong: i + 1, weak: i });
  }
  pairs.sort((left, right) => seedOrder[left.strong] - seedOrder[right.strong]);
  const remaining = advantages.filter(player => player.waivers === 0);
  if (remaining.length !== pairs.length * 2) throw new Error("トーナメントの対戦枠数が不正です。");
  for (const [index, pair] of pairs.entries()) {
    slots[pair.strong] = remaining[index].id;
    slots[pair.weak] = remaining[remaining.length - 1 - index].id;
  }
  return { seedPlayerIds, slots };
}
