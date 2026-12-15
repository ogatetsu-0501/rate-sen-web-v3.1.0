import { describe, expect, it } from "vitest";
import { parseMonthlyTournamentData } from "../publishedTournamentAssetValidation";

const month = "2026-12";
const fixture = {
  version: 1, month, "generated-at": "2026-12-14T00:00:00Z",
  tournaments: {},
  "private-data": { "key-id": "fixture", iv: "fixture-iv", ciphertext: "fixture-payload" },
};

describe("月別公開データの見出しと入れ物", () => {
  it("大会がない月の正常な空マップを公開済み月別データとして保持する", () => {
    const emptyMonth = parseMonthlyTournamentData(fixture, month);
    expect(emptyMonth).toBe(fixture);
    expect(emptyMonth.tournaments).toStrictEqual({});
  });

  it("旧形式の月別データを包み直さず返し、個別行の照合は利用時に残す", () => {
    const withDeferredDetails = { ...fixture, tournaments: { "fixture-tournament": null } };
    expect(parseMonthlyTournamentData(withDeferredDetails, month)).toBe(withDeferredDetails);
  });

  it.each([
    ["月が異なる", { ...fixture, month: "2026-11" }],
    ["版が数値でない", { ...fixture, version: "1" }],
    ["生成時刻が未設定", { ...fixture, "generated-at": null }],
    ["大会の入れ物が一覧", { ...fixture, tournaments: [] }],
    ["配信用の容器が不足", { ...fixture, "private-data": { "key-id": "fixture", iv: "fixture-iv" } }],
  ])("%sときは今までと同じ形式エラーを返す", (_label, value) => {
    expect(() => parseMonthlyTournamentData(value, month)).toThrow("公開月別大会データの形式を確認できませんでした。");
  });
});
