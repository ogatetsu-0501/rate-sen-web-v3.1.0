import type { TeamParticipant, TeamRound, TeamGroupingResult } from "./types";

export const MIN_TEAM_COUNT = 2;
export const MAX_TEAM_COUNT = 12;

export function canUseTeamCount(teamCount: number, participantCount: number): boolean {
  const isSupportedCount = Number.isInteger(teamCount) && teamCount >= MIN_TEAM_COUNT && teamCount <= MAX_TEAM_COUNT;
  return isSupportedCount && teamCount <= participantCount;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

export function sameDayPairFrequencies(
  history: readonly TeamRound[],
  date: string,
): Map<string, number> {
  const result = new Map<string, number>();
  for (const round of history) {
    if (round.date !== date) continue;
    for (const team of round.teams) {
      for (let i = 0; i < team.length; i += 1) {
        for (let j = i + 1; j < team.length; j += 1) {
          const key = pairKey(team[i], team[j]);
          result.set(key, (result.get(key) ?? 0) + 1);
        }
      }
    }
  }
  return result;
}

export function countRepeatedPairs(
  teams: readonly (readonly string[])[],
  frequencies: ReadonlyMap<string, number>,
): number {
  let repeated = 0;
  for (const team of teams) {
    for (let i = 0; i < team.length; i += 1) {
      for (let j = i + 1; j < team.length; j += 1) {
        if ((frequencies.get(pairKey(team[i], team[j])) ?? 0) > 0) repeated += 1;
      }
    }
  }
  return repeated;
}

interface Penalty {
  repeated: number;
  frequency: number;
}

/** 最優先でペア重複数を減らし、次に何度も組んだペアを避ける。 */
function penalty(teams: readonly (readonly TeamParticipant[])[], frequencies: ReadonlyMap<string, number>): Penalty {
  let repeated = 0;
  let frequency = 0;
  for (const team of teams) {
    for (let i = 0; i < team.length; i += 1) {
      for (let j = i + 1; j < team.length; j += 1) {
        const count = frequencies.get(pairKey(team[i].id, team[j].id)) ?? 0;
        if (count) {
          repeated += 1;
          frequency += count * count;
        }
      }
    }
  }
  return { repeated, frequency };
}

function better(a: Penalty, b: Penalty): boolean {
  return a.repeated < b.repeated || (a.repeated === b.repeated && a.frequency < b.frequency);
}

function shuffle<T>(input: readonly T[], random: () => number): T[] {
  const copy = [...input];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** チームごとの人数差は最大1名。先にシャッフルしてから均等に分割する。 */
function distribute(players: readonly TeamParticipant[], teamCount: number, random: () => number): TeamParticipant[][] {
  const ordered = shuffle(players, random);
  const groups: TeamParticipant[][] = [];
  let offset = 0;
  for (let i = 0; i < teamCount; i += 1) {
    const count = Math.floor(players.length / teamCount) + (i < players.length % teamCount ? 1 : 0);
    groups.push(ordered.slice(offset, offset + count));
    offset += count;
  }
  return groups;
}

interface ScoredGrouping {
  groups: TeamParticipant[][];
  score: Penalty;
}

function keepBetterGrouping(
  groups: TeamParticipant[][],
  score: Penalty,
  best: ScoredGrouping,
): ScoredGrouping {
  return better(score, best.score) ? { groups: groups.map((group) => [...group]), score } : best;
}

function swapParticipants(a: TeamParticipant[], ai: number, b: TeamParticipant[], bi: number): void {
  [a[ai], b[bi]] = [b[bi], a[ai]];
}

/** 差分でも総当たりと同じ整数結果になる範囲だけを最適化する。 */
function canUsePenaltyDelta(participantCount: number, frequencies: ReadonlyMap<string, number>): boolean {
  let maxFrequency = 0;
  for (const count of frequencies.values()) maxFrequency = Math.max(maxFrequency, count);
  const maxPairs = participantCount * (participantCount - 1) / 2;
  return Number.isSafeInteger(maxPairs * maxFrequency ** 2);
}

function addReplacementPenalty(
  score: Penalty,
  group: readonly TeamParticipant[],
  index: number,
  incomingId: string,
  frequencies: ReadonlyMap<string, number>,
): void {
  const previousId = group[index].id;
  for (let i = 0; i < group.length; i += 1) {
    if (i === index) continue;
    const teammateId = group[i].id;
    const previous = frequencies.get(pairKey(previousId, teammateId)) ?? 0;
    const incoming = frequencies.get(pairKey(incomingId, teammateId)) ?? 0;
    score.repeated += Number(incoming > 0) - Number(previous > 0);
    score.frequency += incoming ** 2 - previous ** 2;
  }
}

function improveCandidate(
  groups: TeamParticipant[][],
  frequencies: ReadonlyMap<string, number>,
  steps: number,
  random: () => number,
  best: ScoredGrouping,
  isPenaltyDeltaEnabled: boolean,
): ScoredGrouping {
  let current = penalty(groups, frequencies);
  let result = keepBetterGrouping(groups, current, best);
  if (result.score.repeated === 0) return result;

  for (let step = 0; step < steps; step += 1) {
    const a = Math.floor(random() * groups.length);
    let b = Math.floor(random() * (groups.length - 1));
    if (b >= a) b += 1;
    const ai = Math.floor(random() * groups[a].length);
    const bi = Math.floor(random() * groups[b].length);
    const teamA = groups[a];
    const teamB = groups[b];
    let next: Penalty;
    if (isPenaltyDeltaEnabled) {
      next = { ...current };
      addReplacementPenalty(next, teamA, ai, teamB[bi].id, frequencies);
      addReplacementPenalty(next, teamB, bi, teamA[ai].id, frequencies);
    } else {
      swapParticipants(teamA, ai, teamB, bi);
      next = penalty(groups, frequencies);
    }
    const isTiedScore = next.repeated === current.repeated && next.frequency === current.frequency;
    if (better(next, current) || (isTiedScore && random() < 0.12)) {
      if (isPenaltyDeltaEnabled) swapParticipants(teamA, ai, teamB, bi);
      current = next;
      result = keepBetterGrouping(groups, next, result);
    } else if (!isPenaltyDeltaEnabled) {
      swapParticipants(teamA, ai, teamB, bi);
    }
  }
  return result;
}

/**
 * 完全ランダムな候補を複数生成してから、異なるチームの2人を交換して
 * 同日ペア再発の少ない候補を探します。最良候補が複数ならランダム性を残します。
 * 同じペアを避け切れない人数構成でも、人数の公平さは守ります。
 */
export function makeTeamGrouping(
  participants: readonly TeamParticipant[],
  teamCount: number,
  date: string,
  history: readonly TeamRound[],
  random: () => number = Math.random,
): TeamGroupingResult {
  if (!canUseTeamCount(teamCount, participants.length)) {
    throw new Error(`チーム数は${MIN_TEAM_COUNT}〜${MAX_TEAM_COUNT}で、参加人数以下にしてください。`);
  }
  if (!date) throw new Error("チーム分けの日付が指定されていません。");
  if (new Set(participants.map((p) => p.id)).size !== participants.length || participants.some((p) => !p.id)) {
    throw new Error("参加者が重複しているか、識別番号がありません。");
  }

  const frequencies = sameDayPairFrequencies(history, date);
  // 履歴がない場合は余計な最適化をせず、毎回ランダムに分けます。
  if (frequencies.size === 0) {
    return { groups: distribute(participants, teamCount, random), repeatedPairs: 0 };
  }

  const initial = distribute(participants, teamCount, random);
  let best: ScoredGrouping = { groups: initial, score: penalty(initial, frequencies) };
  const restarts = Math.min(60, Math.max(16, participants.length * 2));
  const steps = Math.min(700, Math.max(140, participants.length * 14));

  const isPenaltyDeltaEnabled = canUsePenaltyDelta(participants.length, frequencies);

  for (let attempt = 0; attempt < restarts; attempt += 1) {
    const groups = attempt === 0 ? best.groups.map((group) => [...group]) : distribute(participants, teamCount, random);
    best = improveCandidate(groups, frequencies, steps, random, best, isPenaltyDeltaEnabled);
    if (best.score.repeated === 0) break;
  }

  // A/B/Cラベルだけ毎回ランダムにする。ペア関係は変わりません。
  return {
    groups: shuffle(best.groups.map((group) => shuffle(group, random)), random),
    repeatedPairs: best.score.repeated,
  };
}
