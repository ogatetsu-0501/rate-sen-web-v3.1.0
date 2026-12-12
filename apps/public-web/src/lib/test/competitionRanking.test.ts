import { describe, expect, it } from "vitest";
import { competitionRanking } from "../competitionRanking";

describe("公開レートの競技順位", () => {
  it("同率の人数分だけ次の順位を飛ばし、0点と順番を保持する", () => {
    const rows = [1600, 1600, 1599, 1599, 0].map((rating, index) => ({ rating, index }));
    const ranked = [...competitionRanking(rows)];
    expect(ranked.map(([, rank]) => rank)).toEqual([1, 1, 3, 3, 5]);
    expect(ranked.map(([entry]) => entry)).toEqual(rows);
    expect(ranked[4][0]).toBe(rows[4]);
  });

  it("この場では再丸めせず、入力順を維持する", () => {
    const entries = [{ rating: 1700.01 }, { rating: 1700 }, { rating: 1400 }, { rating: 1500 }];
    expect([...competitionRanking(entries)]).toEqual(entries.map((entry, index) => [entry, index + 1]));
    expect([...competitionRanking([])]).toEqual([]);
  });

  it("先頭または該当行で止める場合は残りの行を見ない", () => {
    const rows = [{ rating: 1600 }, { get rating(): number { throw Error("不要な行"); } }];
    for (const [entry, rank] of competitionRanking(rows)) {
      expect(entry).toBe(rows[0]);
      expect(rank).toBe(1);
      break;
    }
  });
});
