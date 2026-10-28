/** ブラウザ上だけで行うランダムチーム分け。同じ日のペア履歴だけを参照します。 */
export interface TeamParticipant {
  id: string;
  name: string;
}

/** v6.2.0旧方式の履歴も読み取るためmodeは任意で残します。 */
export interface TeamRound {
  id: string;
  date: string;
  createdAt: string;
  teams: string[][];
  mode?: "ranked" | "balanced";
}

export interface TeamGroupingResult {
  groups: TeamParticipant[][];
  /** 過去に一度でも同じチームだったペアの今回の件数 */
  repeatedPairs: number;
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
  if (!Number.isInteger(teamCount) || teamCount < 2 || teamCount > 12 || teamCount > participants.length) {
    throw new Error("チーム数は2〜12で、参加人数以下にしてください。");
  }
  if (!date) throw new Error("組み分け日が指定されていません。");
  if (new Set(participants.map((p) => p.id)).size !== participants.length || participants.some((p) => !p.id)) {
    throw new Error("参加者が重複しているか、識別番号がありません。");
  }

  const frequencies = sameDayPairFrequencies(history, date);
  // 履歴がない場合は余計な最適化をせず、毎回ランダムに分けます。
  if (frequencies.size === 0) {
    return { groups: distribute(participants, teamCount, random), repeatedPairs: 0 };
  }

  let best = distribute(participants, teamCount, random);
  let bestScore = penalty(best, frequencies);
  const restarts = Math.min(60, Math.max(16, participants.length * 2));
  const steps = Math.min(700, Math.max(140, participants.length * 14));

  for (let attempt = 0; attempt < restarts; attempt += 1) {
    const groups = attempt === 0 ? best.map((group) => [...group]) : distribute(participants, teamCount, random);
    let current = penalty(groups, frequencies);
    if (better(current, bestScore)) {
      best = groups.map((group) => [...group]);
      bestScore = current;
    }
    if (bestScore.repeated === 0) break;

    for (let step = 0; step < steps; step += 1) {
      const a = Math.floor(random() * teamCount);
      let b = Math.floor(random() * (teamCount - 1));
      if (b >= a) b += 1;
      const ai = Math.floor(random() * groups[a].length);
      const bi = Math.floor(random() * groups[b].length);
      [groups[a][ai], groups[b][bi]] = [groups[b][bi], groups[a][ai]];
      const next = penalty(groups, frequencies);
      if (better(next, current) || (next.repeated === current.repeated && next.frequency === current.frequency && random() < 0.12)) {
        current = next;
        if (better(next, bestScore)) {
          best = groups.map((group) => [...group]);
          bestScore = next;
        }
      } else {
        [groups[a][ai], groups[b][bi]] = [groups[b][bi], groups[a][ai]];
      }
    }
    if (bestScore.repeated === 0) break;
  }

  // A/B/Cラベルだけ毎回ランダムにする。ペア関係は変わりません。
  return {
    groups: shuffle(best.map((group) => shuffle(group, random)), random),
    repeatedPairs: bestScore.repeated,
  };
}
