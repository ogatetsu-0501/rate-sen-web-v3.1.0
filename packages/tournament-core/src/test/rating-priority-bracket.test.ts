import { describe, expect, it } from "vitest";
import { isRatingPriorityBracketSlots } from "@shared/tournament-seed-slots.mjs";
import type { MatchRecord, RatingState, TournamentRecord } from "@shared/types";
import { buildRatingPriorityBracket, tournamentBracketSize } from "../rating-priority-bracket";
import { derivePlacements, nextFinalsMatch } from "../bracket";
import { validateTournament } from "../validation";

const spread = [1800, 1750, 1700, 1650, 1600, 1575, 1550, 1525];
function fixture(count: number, rates: number[]) {
  const ids = Array.from({ length: count }, (_, i) => `p${i + 1}`);
  const states: Record<string, RatingState> = Object.fromEntries(ids.map((id, i) => [
    id, { rating: rates[i] ?? 1490 - i, deviation: 50, volatility: 0.06 },
  ]));
  return { ids, states };
}

function waivers(slots: Array<string | null>, id: string) {
  const pos = slots.indexOf(id);
  const first = Math.floor(pos / 2) * 2;
  const second = Math.floor(pos / 4) * 4;
  const onlyId = (group: Array<string | null>) => group.filter(value => value !== null).length === 1;
  if (slots.length >= 8 && onlyId(slots.slice(second, second + 4))) return 2;
  if (slots.length >= 4 && onlyId(slots.slice(first, first + 2))) return 1;
  return 0;
}

function record(ids: string[], bracket: ReturnType<typeof buildRatingPriorityBracket>, third: boolean): TournamentRecord {
  return {
    "tournament-id": "test",
    "tournament-name": "レート優先テスト",
    "held-on": "2026-12-22",
    "participant-ids": ids,
    "tournament-format": "tournament-only",
    "tournament-seed-player-ids": bracket.seedPlayerIds,
    "tournament-seed-slots": bracket.slots,
    "preliminary-league-count": 1,
    "preliminary-match-count": 0,
    "finals-advance-mode": "standard",
    "finals-third-place-match": third,
    "preliminary-groups": {},
    "group-janken-orders": {},
    "confirmed-preliminary-rankings": {},
    "preliminary-finalized-at": "",
    "placement-player-ids": [],
    "bey-entries": {},
    "finalized-at": "",
    "created-at": "2026-12-22",
    "updated-at": "2026-12-22",
    revision: 1,
  };
}

describe("レート優先段階シード", () => {
  it.each(Array.from({ length: 31 }, (_, i) => i + 2))("%i 人: 最小枠・1人1枠・順位単調・全実試合を完了する", count => {
    for (const rates of [spread, [1600, 1590, 1580, 1570, 1560, 1550, 1540, 1530], [], Array(count).fill(1800), [1900], Array.from({length: count}, (_, i) => 1900-i*8)]) {
      const { ids, states } = fixture(count, rates);
      const bracket = buildRatingPriorityBracket(ids, states, "fixture");
      expect(bracket.slots).toHaveLength(tournamentBracketSize(count));
      expect(new Set(bracket.slots.filter(id => id !== null))).toEqual(new Set(ids));
      expect(isRatingPriorityBracketSlots(bracket.slots, ids)).toBe(true);
      const byes = bracket.seedPlayerIds.map(id => waivers(bracket.slots, id));
      for (let i = 0; i < byes.length - 1; i += 1) {
        expect(byes[i]).toBeGreaterThanOrEqual(byes[i + 1]);
        if (states[bracket.seedPlayerIds[i]].rating <= 1500) expect(byes[i]).toBeLessThanOrEqual(1);
      }
      expect(byes.reduce<number>((sum, value) => sum + 2 ** value - 1, 0)).toBe(bracket.slots.length - count);
      if (count >= 9) {
        const topFourQuarters = bracket.seedPlayerIds.slice(0, 4)
          .map(id => Math.floor(bracket.slots.indexOf(id) / (bracket.slots.length / 4)));
        expect(new Set(topFourQuarters).size).toBe(4);
      }
      for (const third of [false, true]) {
        const tournament = record(ids, bracket, third);
        validateTournament(tournament);
        const matches: MatchRecord[] = [];
        for (let i = 0; i <= count; i++) {
          const scheduled = nextFinalsMatch(tournament, matches);
          if (!scheduled) break;
          const p1 = scheduled["player-1-management-id"];
          const p2 = scheduled["player-2-management-id"];
          expect(p1).not.toBe(p2);
          expect(ids).toContain(p1);
          expect(ids).toContain(p2);
          const p1Higher = bracket.seedPlayerIds.indexOf(p1) < bracket.seedPlayerIds.indexOf(p2);
          matches.push({
            ...scheduled, "match-id": `match-${i}`, "player-1-score": p1Higher ? 4 : 0,
            "player-2-score": p1Higher ? 0 : 4, "is-forfeit": false, status: "completed", "created-at": "", "updated-at": "",
          });
        }
        const normal = matches.filter(match => match["round-name"] !== "3位決定戦");
        expect(normal).toHaveLength(count - 1);
        expect(nextFinalsMatch(tournament, matches)).toBeNull();
        const final = normal.at(-1)!;
        expect(new Set([final["player-1-management-id"], final["player-2-management-id"]])).toEqual(new Set(bracket.seedPlayerIds.slice(0, 2)));
        expect(derivePlacements(tournament, matches)[0]).toBe(bracket.seedPlayerIds[0]);
      }
    }
  });

  it.each([
    [17, 4, 3], [18, 4, 2], [19, 3, 4], [20, 3, 3], [21, 3, 2], [22, 2, 4],
    [23, 2, 3], [24, 2, 2], [25, 1, 4], [26, 1, 3], [27, 0, 5], [28, 0, 4],
    [29, 0, 3], [30, 0, 2], [31, 0, 1], [32, 0, 0],
  ])("%i 人: 会話中の試算と一致（2回免除 %i、1回免除 %i）", (count, twice, once) => {
    const { ids, states } = fixture(count, spread);
    const { slots } = buildRatingPriorityBracket(ids, states, "fixture");
    expect(ids.filter(id => waivers(slots, id) === 2)).toHaveLength(twice);
    expect(ids.filter(id => waivers(slots, id) === 1)).toHaveLength(once);
  });

  it("1500以下同士は実レートが異なっても同順位の抽選とし、seedで再現できる", () => {
    const { ids, states } = fixture(30, []);
    const equal = Object.fromEntries(ids.map(id => [id, { ...states[id], rating: 1500 }]));
    const first = buildRatingPriorityBracket(ids, states, "fixture");
    expect(first).toEqual(buildRatingPriorityBracket(ids.toReversed(), equal, "fixture"));
    expect(first.seedPlayerIds).not.toEqual(buildRatingPriorityBracket(ids, equal, "other-seed").seedPlayerIds);
    expect(first.slots.filter(id => id !== null && waivers(first.slots, id) === 1)).toHaveLength(2);
  });

  it("32名の通常対戦は残った上下位を一人ずつ組み合わせる", () => {
    const { ids, states } = fixture(32, Array.from({length: 32}, (_, i) => 1900-i*8));
    const { slots, seedPlayerIds } = buildRatingPriorityBracket(ids, states, "fixture");
    for (let i = 0; i < slots.length; i += 2) {
      expect(seedPlayerIds.indexOf(slots[i]!) + seedPlayerIds.indexOf(slots[i + 1]!)).toBe(31);
    }
  });

  it("欠落・重複・空欄だけの4枠・非トーナメント形式を拒否する", () => {
    const { ids, states } = fixture(17, spread);
    const bracket = buildRatingPriorityBracket(ids, states, "fixture");
    const tournament = record(ids, bracket, false);
    expect(() => validateTournament({ ...tournament, "tournament-seed-slots": [...bracket.slots.slice(1), "unknown"] })).toThrow();
    expect(() => validateTournament({ ...tournament, "tournament-format": "league-only" })).toThrow();
    expect(isRatingPriorityBracketSlots([...Array(4).fill(null), ...ids, ...Array(11).fill(null)], ids)).toBe(false);
  });
});
