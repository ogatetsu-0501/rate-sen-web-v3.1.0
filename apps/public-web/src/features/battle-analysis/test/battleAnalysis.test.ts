import { describe, expect, it } from "vitest";
import type { PartsData } from "@shared/types";
import type { BattleAnalysisBatch, BattleEvent } from "../types";
import {
  calculateFirstToNWinRate,
  calculateFinishDistribution,
  swapAnalysisSides,
  compareBattleFeatures,
  createBattleFeatureMatcher,
  getMatchingServerEvents,
  isValidAnalysisBatch,
  validateAnalysisBey,
} from "../battleAnalysis";

const parts: PartsData = {
  version: 1,
  "updated-at": "",
  categories: [
    { "type-id": "Bl", name: "ブレード", "sort-order": 1, enabled: true },
    { "type-id": "Ra", name: "ラチェット", "sort-order": 2, enabled: true },
    { "type-id": "Bi", name: "ビット", "sort-order": 3, enabled: true },
    { "type-id": "RaBl", name: "ラチェット一体型ブレード", "sort-order": 4, enabled: true },
    { "type-id": "RaBi", name: "ラチェット一体型ビット", "sort-order": 5, enabled: true },
  ],
  parts: [
    { "part-id": "Bl-A", "type-id": "Bl", "part-name-id": "A", name: "A", enabled: true },
    { "part-id": "Bl-B", "type-id": "Bl", "part-name-id": "B", name: "B", enabled: true },
    { "part-id": "Ra-A", "type-id": "Ra", "part-name-id": "A", name: "1-60", enabled: true },
    { "part-id": "Ra-B", "type-id": "Ra", "part-name-id": "B", name: "5-60", enabled: true },
    { "part-id": "Bi-A", "type-id": "Bi", "part-name-id": "A", name: "F", enabled: true },
    { "part-id": "Bi-B", "type-id": "Bi", "part-name-id": "B", name: "B", enabled: true },
    { "part-id": "Bi-LR", "type-id": "Bi", "part-name-id": "LR", name: "LR(ローラッシュ)", enabled: true },
    { "part-id": "RaBl-A", "type-id": "RaBl", "part-name-id": "A", name: "グローリーワルキューレ", enabled: true },
    { "part-id": "RaBi-A", "type-id": "RaBi", "part-name-id": "A", name: "一体型ビット", enabled: true },
  ],
};
const leftBey = { parts: ["Bl-A", "Ra-A", "Bi-A"] };
const rightBey = { parts: ["Bl-B", "Ra-B", "Bi-B"] };

function batch(left = leftBey, right = rightBey, events: BattleEvent[] = []): BattleAnalysisBatch {
  return {
    version: 1,
    "owner-id": "test-owner",
    "left-bey": left,
    "right-bey": right,
    events,
    "created-at": "2026-11-09T00:00:00.000Z",
  };
}

describe("独立した詳細対戦分析", () => {
  it("左右入れ替えで全シュートの勝者だけを反転し、元の順番を保つ", () => {
    const draft = {
      "left-bey": leftBey,
      "right-bey": rightBey,
      events: [
        { side: "left" as const, finish: "spin" as const },
        { side: "right" as const, finish: "burst" as const },
      ],
    };
    const swapped = swapAnalysisSides(draft);
    expect(swapped["left-bey"]).toEqual(rightBey);
    expect(swapped["right-bey"]).toEqual(leftBey);
    expect(swapped.events).toEqual([
      { side: "right", finish: "spin" },
      { side: "left", finish: "burst" },
    ]);
    expect(swapAnalysisSides(swapped)).toEqual(draft);
  });

  it("左右のフィニッシュ8種類の件数と割合が100%になる", () => {
    const events: BattleEvent[] = [
      { side: "left", finish: "spin" },
      { side: "left", finish: "spin" },
      { side: "right", finish: "over" },
      { side: "right", finish: "burst" },
    ];
    const rows = calculateFinishDistribution(events);
    expect(rows).toHaveLength(8);
    expect(rows.find((row) => row.side === "left" && row.finish === "spin")).toEqual({
      side: "left",
      finish: "spin",
      count: 2,
      "percent-of-all": 50,
    });
    expect(rows.find((row) => row.side === "right" && row.finish === "over")?.["percent-of-all"]).toBe(25);
    expect(rows.reduce((sum, row) => sum + row["percent-of-all"], 0)).toBeCloseTo(100);
    expect(calculateFinishDistribution([]).every((row) => row.count === 0)).toBe(true);
  });

  it("決まり手の表示順を維持し、無効記録を件数と割合から除外する", () => {
    const malformed = { side: "left", finish: "invalid" } as unknown as BattleEvent;
    const events: readonly BattleEvent[] = Object.freeze([
      { side: "right", finish: "extreme" },
      malformed,
      { side: "left", finish: "spin" },
      { side: "right", finish: "extreme" },
      { side: "left", finish: "over" },
    ] satisfies BattleEvent[]);
    const rows = calculateFinishDistribution(events);

    expect(rows.map(row => [row.side, row.finish])).toEqual([
      ["left", "spin"], ["left", "over"], ["left", "burst"], ["left", "extreme"],
      ["right", "spin"], ["right", "over"], ["right", "burst"], ["right", "extreme"],
    ]);
    expect(rows.map(row => row.count)).toEqual([1, 1, 0, 0, 0, 0, 0, 2]);
    expect(rows.map(row => row["percent-of-all"])).toEqual([25, 25, 0, 0, 0, 0, 0, 50]);
    expect(calculateFinishDistribution([malformed]).map(row => row["percent-of-all"]))
      .toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("記録ゼロ・無効ポイント数では勝率を表示しない", () => {
    expect(calculateFirstToNWinRate([], 4)).toBeNull();
    expect(calculateFirstToNWinRate([{ side: "left", finish: "spin" }], 0)).toBeNull();
  });

  it("全勝なら100%、全敗なら0%になる", () => {
    expect(calculateFirstToNWinRate([{ side: "left", finish: "spin" }], 4)).toBe(100);
    expect(calculateFirstToNWinRate([{ side: "right", finish: "extreme" }], 4)).toBe(0);
  });

  it("対称なスピン勝利が半々なら、4ポイント先取も50%になる", () => {
    const events: BattleEvent[] = [
      { side: "left", finish: "spin" },
      { side: "right", finish: "spin" },
    ];
    expect(calculateFirstToNWinRate(events, 4)).toBeCloseTo(50, 7);
  });

  it("1ポイント先取でも決まり手の得点配分で正しく勝率を求める", () => {
    const events: BattleEvent[] = [
      { side: "left", finish: "extreme" },
      { side: "right", finish: "spin" },
    ];
    expect(calculateFirstToNWinRate(events, 1)).toBeCloseTo(50, 7);
  });

  it("左右が逆の送信結果を反転して比較する", () => {
    const input: BattleEvent[] = [
      { side: "right", finish: "burst" },
      { side: "left", finish: "over" },
    ];
    const records = getMatchingServerEvents([batch(rightBey, leftBey, input)], leftBey, rightBey, parts, "blade-ratchet-bit");
    expect(records).toEqual([
      { side: "left", finish: "burst" },
      { side: "right", finish: "over" },
    ]);
  });

  it("ブレード＋ビットだけが一致した結果も分類に含む", () => {
    const changedLeft = { parts: ["Bl-A", "Ra-B", "Bi-A"] };
    const input: BattleEvent[] = [{ side: "left", finish: "spin" }];
    const records = getMatchingServerEvents([batch(changedLeft, rightBey, input)], leftBey, rightBey, parts, "blade-bit");
    expect(records).toEqual(input);
    expect(getMatchingServerEvents([batch(changedLeft, rightBey, input)], leftBey, rightBey, parts, "blade-ratchet-bit")).toEqual([]);
  });

  it("7つの比較区分を保持し、大会データは入力に取らない", () => {
    const entries: BattleEvent[] = [{ side: "left", finish: "spin" }];
    const match = createBattleFeatureMatcher([batch(leftBey, rightBey, entries)], leftBey, rightBey, parts);
    const rows = compareBattleFeatures(calculateFirstToNWinRate(entries, 4), match, 4);
    expect(rows.map((item) => item.type)).toEqual([
      "blade", "blade-bit", "blade-ratchet", "ratchet-bit", "ratchet", "bit", "blade-ratchet-bit",
    ]);
    expect(rows.every((item) => item["server-win-rate"] === 100)).toBe(true);
  });

  it("グローリーワルキューレ＋LRを2パーツ構成で登録できる", () => {
    const gloryBey = { parts: ["RaBl-A", "Bi-LR"] };
    expect(validateAnalysisBey(gloryBey, parts)).toBe(true);
    expect(validateAnalysisBey({ parts: ["RaBl-A", "Ra-A", "Bi-LR"] }, parts)).toBe(false);
    expect(validateAnalysisBey({ parts: ["Bl-A", "RaBl-A", "Bi-LR"] }, parts)).toBe(false);
    const entries: BattleEvent[] = [{ side: "right", finish: "burst" }];
    const records = getMatchingServerEvents(
      [batch(leftBey, gloryBey, entries)], leftBey, gloryBey, parts, "blade-ratchet-bit",
    );
    expect(records).toEqual(entries);
  });

  it("サーバー投稿の下限50件と上限500件を検査する", () => {
    const event: BattleEvent = { side: "left", finish: "spin" };
    expect(isValidAnalysisBatch(batch(leftBey, rightBey, Array(49).fill(event)))).toBe(false);
    expect(isValidAnalysisBatch(batch(leftBey, rightBey, Array(50).fill(event)))).toBe(true);
    expect(isValidAnalysisBatch(batch(leftBey, rightBey, Array(501).fill(event)))).toBe(false);
  });
  it("ブレード＋ラチェット一体型ビットの2パーツ構成を完成と判定する", () => {
    const integratedBey = { parts: ["Bl-B", "RaBi-A"] };
    expect(validateAnalysisBey(integratedBey, parts)).toBe(true);
    expect(validateAnalysisBey({ parts: ["Bl-B", "RaBi-A", "Bi-A"] }, parts)).toBe(false);
    expect(validateAnalysisBey({ parts: ["Bl-B", "RaBi-A", "Ra-A"] }, parts)).toBe(false);
    expect(validateAnalysisBey({ parts: ["Bl-B", "RaBi-A", "RaBi-A"] }, parts)).toBe(false);
  });

  it("ラチェット一体型ブレード＋通常ビットを完成と判定する", () => {
    expect(validateAnalysisBey({ parts: ["RaBl-A", "Bi-A"] }, parts)).toBe(true);
    expect(validateAnalysisBey({ parts: ["RaBl-A", "Ra-A", "Bi-A"] }, parts)).toBe(false);
  });

  it("一体型ラチェットビットでも7区分の比較キーを揃える", () => {
    const integratedBey = { parts: ["Bl-B", "RaBi-A"] };
    const entries: BattleEvent[] = [{ side: "right", finish: "spin" }];
    const matches = [batch(leftBey, integratedBey, entries)];
    for (const type of ["blade", "blade-ratchet", "blade-bit", "ratchet-bit", "ratchet", "bit", "blade-ratchet-bit"] as const) {
      expect(getMatchingServerEvents(matches, leftBey, integratedBey, parts, type)).toEqual(entries);
    }
  });

});

it.each([[49, false], [50, true], [500, true], [501, false]] as const)(
  "詳細対戦の投稿対象は%s件の場合に%sとなる",
  (count, valid) => {
    const events = Array.from({ length: count }, (): BattleEvent => ({ side: "left", finish: "spin" }));
    expect(isValidAnalysisBatch(batch(leftBey, rightBey, events))).toBe(valid);
  },
);
