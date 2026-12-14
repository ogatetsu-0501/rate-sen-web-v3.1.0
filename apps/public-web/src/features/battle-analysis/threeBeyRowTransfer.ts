import { THREE_BEY_DECK_SIZE } from "./threeBeyRules";
import type { ThreeBeyOrderAnalysis, ThreeBeyOrderRow } from "./types";

interface PackedThreeBeyRows {
  readonly "order-length": number;
  readonly orders: Uint16Array<ArrayBuffer>;
  readonly "win-rates": Float64Array<ArrayBuffer>;
}

export type ThreeBeyDisplayAnalysis = Omit<ThreeBeyOrderAnalysis, "all-rows"> & {
  "all-rows": PackedThreeBeyRows;
};

function encodeOrder(order: readonly number[]): number {
  let key = 0;
  for (const index of order) {
    key = key * THREE_BEY_DECK_SIZE + index;
  }
  return key;
}

function decodeOrder(key: number, length: number): number[] {
  const order = new Array<number>(length);
  for (let index = length - 1; index >= 0; index -= 1) {
    order[index] = key % THREE_BEY_DECK_SIZE;
    key = Math.floor(key / THREE_BEY_DECK_SIZE);
  }
  return order;
}

/** 1〜4点先取の計算結果は各順が同じ長さ（最大7手）、各手が0〜2。3進数1つに詰める。 */
export function packThreeBeyRows(rows: readonly ThreeBeyOrderRow[]): PackedThreeBeyRows {
  const orders = new Uint16Array(rows.length * 2);
  const winRates = new Float64Array(rows.length);
  for (const [index, row] of rows.entries()) {
    orders[index * 2] = encodeOrder(row["own-order"]);
    orders[index * 2 + 1] = encodeOrder(row["opponent-order"]);
    winRates[index] = row["own-win-rate"];
  }
  return { "order-length": rows[0]?.["own-order"].length ?? 0, orders, "win-rates": winRates };
}

/** 並び順と元の勝率を維持したまま、表示するページ分だけ通常の行に戻す。 */
export function readThreeBeyRowsPage(rows: PackedThreeBeyRows, start: number, limit: number): ThreeBeyOrderRow[] {
  const result: ThreeBeyOrderRow[] = [];
  const end = Math.min(start + limit, rows["win-rates"].length);
  for (let index = start; index < end; index += 1) {
    result.push({
      "own-order": decodeOrder(rows.orders[index * 2], rows["order-length"]),
      "opponent-order": decodeOrder(rows.orders[index * 2 + 1], rows["order-length"]),
      "own-win-rate": rows["win-rates"][index],
    });
  }
  return result;
}
