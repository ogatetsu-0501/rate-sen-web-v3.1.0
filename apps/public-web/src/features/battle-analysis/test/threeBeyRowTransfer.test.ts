import { describe, expect, it } from "vitest";
import { packThreeBeyRows, readThreeBeyRowsPage } from "../threeBeyRowTransfer";

describe("3ベイ結果のWorker転送", () => {
  it.each([1, 3, 5, 7])("%i手の順序・先頭の0・倍精度の勝率を維持する", (length) => {
    const rows = [0, 100, 42.3417831, 42.3417831].map((rate, index) => ({
      "own-order": Array.from({ length }, (_, move) => (index + move) % 3),
      "opponent-order": Array.from({ length }, (_, move) => (index + move + 2) % 3),
      "own-win-rate": rate,
    }));
    const packed = packThreeBeyRows(rows);
    const transferred = structuredClone(packed, { transfer: [packed.orders.buffer, packed["win-rates"].buffer] });
    expect(packed.orders.byteLength).toBe(0);
    expect(readThreeBeyRowsPage(transferred, 0, rows.length)).toEqual(rows);
    expect(readThreeBeyRowsPage(transferred, rows.length - 1, 100)).toEqual(rows.slice(-1));
    expect(readThreeBeyRowsPage(transferred, rows.length, 100)).toEqual([]);
  });

  it("実測データに欠損があって計算行が0件なら空のまま返す", () => {
    const rows = packThreeBeyRows([]);
    expect(readThreeBeyRowsPage(rows, 0, 100)).toEqual([]);
    expect(rows["win-rates"].length).toBe(0);
  });
});
