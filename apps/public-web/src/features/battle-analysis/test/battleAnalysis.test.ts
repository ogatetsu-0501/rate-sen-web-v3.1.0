import { describe, expect, it } from "vitest";
import type { BattleAnalysisBatch, BattleEvent } from "../types";
import type { PartsData } from "@shared/types";
import {
  calculateFirstToNWinRate,
  compareBattleFeatures,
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
    const rows = compareBattleFeatures(entries, [batch(leftBey, rightBey, entries)], leftBey, rightBey, parts, 4);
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
