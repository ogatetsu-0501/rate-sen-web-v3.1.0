import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrivateDataKeyDocument, TournamentStatisticsInput } from "@shared/types";
import type { ScopedTournamentCalculationInput } from "../types";
import { calculateScopedTournament } from "../scopedTournamentCalculation";

const mocks = vi.hoisted(() => ({ recalculate: vi.fn(), statistics: vi.fn(), assets: vi.fn() }));
vi.mock("@workspace/lib/workspaceWorkerClient", () => ({
  recalculateWorkspaceInWorker: mocks.recalculate,
  buildBrowserStatisticsInWorker: mocks.statistics,
  buildPublicationAssetsInWorker: mocks.assets,
}));
const player = { "management-id": "demo", "created-at": "2026-01-02T00:00:00Z", "is-rating-participant": false };
const bundle = { tournament: { "tournament-id": "demo-tournament" }, matches: [
  { "match-id": "old-match", "player-1-score": 0, "player-2-score": null },
] };
const settings = { tournament: 3, month: 4, cumulative: 5 };
const input = {
  revision: 8, proposalId: "demo-proposal", tournamentId: "demo-tournament",
  bundles: [bundle], "calculation-players": [player], masters: { parts: { version: 1, "updated-at": "2026-01-02T00:00:00Z", categories: [], parts: [] } }, settings,
  "recalculation-start-index": 0, "recalculated-tournament-ids": ["demo-tournament"],
  "checkpoint-event-keys": ["event"], "rating-replay-history": { version: 1, checkpoints: [], resets: [] },
  "rating-prefix": [], "statistics-inputs": [], "statistics-input-mode": "browser-v1",
};
const simulate = (value: Record<string, unknown>) =>
  calculateScopedTournament(value as unknown as ScopedTournamentCalculationInput, {} as PrivateDataKeyDocument);

describe("大会計算に渡す原本の検証", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.recalculate.mockRejectedValue(new Error("計算開始"));
  });
  it("旧試合の0点と未入力、非レート選手を変換せずに計算へ渡す", async () => {
    await expect(simulate(input)).rejects.toThrow("計算開始");
    expect(mocks.recalculate).toHaveBeenCalledOnce();
    expect(mocks.recalculate.mock.calls[0][0]).toMatchObject({
      players: [{ "management-id": "demo", "is-rating-participant": false }],
      tournaments: [bundle],
    });
  });
  it.each([
    { "calculation-players": undefined },
    { "calculation-players": [null] },
    { "calculation-players": [{ ...player, "management-id": "" }] },
    { "calculation-players": [{ ...player, "created-at": "未設定" }] },
    { "calculation-players": [{ ...player, "is-rating-participant": "false" }] },
  ])("選手データが欠けていたら計算を始めない %#", async patch => {
    await expect(simulate({ ...input, ...patch })).rejects.toThrow("確定済み計算入力の選手データが不正です。");
    expect(mocks.recalculate).not.toHaveBeenCalled();
  });
  it.each([
    { bundles: [null] },
    { bundles: [{ ...bundle, tournament: null }] },
    { bundles: [{ ...bundle, matches: null }] },
    { bundles: [{ ...bundle, matches: [null] }] },
    { "rating-prefix": [null] },
    { "statistics-inputs": [null] },
  ])("大会・試合の原本が欠けていたら計算を始めない %#", async patch => {
    await expect(simulate({ ...input, ...patch })).rejects.toThrow("確定済み計算入力の大会・試合データが不正です。");
    expect(mocks.recalculate).not.toHaveBeenCalled();
  });
  const validDelta = { "tournament-ids": ["demo-tournament"], months: ["2026-01"] };
  it("差分なしでは旧設定の補完を残し、正しい差分も計算に渡す", async () => {
    await expect(simulate({ ...input, settings: undefined })).rejects.toThrow("計算開始");
    await expect(simulate({ ...input, "statistics-delta-plan": validDelta })).rejects.toThrow("計算開始");
    await expect(simulate({ ...input, "statistics-delta-plan": { ...validDelta, months: [] } })).rejects.toThrow("計算開始");
    expect(mocks.recalculate).toHaveBeenCalledTimes(3);
  });
  it("差分設定の1件と100件は計算へ渡す", async () => {
    const edge = { tournament: 1, month: 100, cumulative: 100 };
    await expect(simulate({ ...input, "statistics-delta-plan": validDelta, settings: edge })).rejects.toThrow("計算開始");
    expect(mocks.recalculate).toHaveBeenCalledOnce();
  });
  it.each([
    { "statistics-delta-plan": null },
    { "statistics-delta-plan": { months: [] } },
    { "statistics-delta-plan": { "tournament-ids": ["別大会"], months: [] } },
    { "statistics-delta-plan": { ...validDelta, months: ["2026-13"] } },
    { "statistics-delta-plan": { ...validDelta, months: ["2026-01", "2026-01"] } },
    { "statistics-delta-plan": validDelta, settings: undefined },
    { "statistics-delta-plan": validDelta, settings: { ...settings, month: 101 } },
    { "statistics-delta-plan": validDelta, settings: { ...settings, cumulative: 0 } },
    { "statistics-delta-plan": validDelta, settings: { ...settings, cumulative: 1.5 } },
    { "statistics-delta-plan": validDelta, settings: { ...settings, tournament: "3" } },
  ])("差分対象と設定が不正なら計算の前に停止する %#", async patch => {
    await expect(simulate({ ...input, ...patch })).rejects.toThrow("統計の差分計画または集計設定が不正です。");
    expect(mocks.recalculate).not.toHaveBeenCalled();
  });
  it.each([
    undefined, null, {}, { parts: null }, { parts: { parts: [] } },
    { parts: { categories: [] } }, { parts: { categories: [], parts: {} } },
  ])("パーツのカテゴリ・項目一覧が不正ならレート計算も始めない %#", async masters => {
    await expect(simulate({ ...input, masters })).rejects.toThrow("確定済み計算入力のパーツマスターが不正です。");
    expect(mocks.recalculate).not.toHaveBeenCalled();
    expect(mocks.statistics).not.toHaveBeenCalled();
    expect(mocks.assets).not.toHaveBeenCalled();
  });
  it.each([
    [{ "recalculation-start-index": -1, "statistics-input-mode": "old" }, "確定済み計算履歴または更新範囲が不正です。"],
    [{ "statistics-input-mode": "old", bundles: [null] }, "新形式の計算入力が不足しています。"],
    [{ "statistics-delta-plan": null, masters: null }, "統計の差分計画または集計設定が不正です。"],
  ])("複数の不備が同時にあっても先に確認すべき原本エラーを返す %#", async (patch, message) => {
    await expect(simulate({ ...input, ...patch })).rejects.toThrow(message);
    expect(mocks.recalculate).not.toHaveBeenCalled();
    expect(mocks.statistics).not.toHaveBeenCalled();
    expect(mocks.assets).not.toHaveBeenCalled();
  });
  const savedHistory = {
    version: 1,
    checkpoints: [{ "event-key": "saved-event", players: { demo: { rating: 1500, deviation: 60, volatility: 0.06 } } }],
    resets: [{ "reset-id": "reset-demo", "held-on": "2026-01-01", "created-at": "2026-01-01T00:00:00Z" }],
  };
  it("最終参加日のない正常なレート履歴は補完せず計算に渡す", async () => {
    await expect(simulate({ ...input, "rating-replay-history": savedHistory })).rejects.toThrow("計算開始");
    expect(mocks.recalculate.mock.calls[0]?.[0]["rating-replay-history"]).toEqual(savedHistory);
  });
  it.each([
    { "rating-replay-history": { ...savedHistory, checkpoints: [null] } },
    { "rating-replay-history": { ...savedHistory, checkpoints: [{ "event-key": "saved-event", players: null }] } },
    { "rating-replay-history": { ...savedHistory, checkpoints: [{ "event-key": 1, players: {} }] } },
    { "rating-replay-history": { ...savedHistory, resets: [null] } },
    { "rating-replay-history": { ...savedHistory, resets: [{ ...savedHistory.resets[0], "held-on": "未設定" }] } },
    { "checkpoint-event-keys": [null] },
  ])("保存履歴・イベント参照が欠けていたら計算前に止める %#", async patch => {
    await expect(simulate({ ...input, ...patch })).rejects.toThrow("確定済みレート履歴の形式が不正です。");
    expect(mocks.recalculate).not.toHaveBeenCalled();
  });

  const olderTournament = {
    "tournament-id": "previous-tournament", "held-on": "2026-01-03",
    "created-at": "2026-01-02T00:00:00Z", revision: 4,
  };
  const cachedInput: TournamentStatisticsInput = {
    ...olderTournament, version: 1, "tournament-name": "合成の過去大会",
    "finalized-at": "2026-01-03T10:00:00Z", "participant-entry-count": 0,
    "match-count": 0, entries: [],
  };
  const withCachedInput = {
    ...input, "rating-prefix": [olderTournament], "statistics-inputs": [cachedInput],
  };

  it("確定原本と同じ版の過去大会の統計入力だけを再利用する", async () => {
    const tournament = { ...bundle.tournament, "held-on": "2026-01-04", "public-ratings": [] };
    const updatedBundle = { ...bundle, tournament, "match-rating-basis": {} };
    const ratingState = { "updated-at": "2026-01-04T00:00:00Z" };
    const checkpoints = [{ "event-key": "event" }];
    const statistics = { fixture: "statistics" };
    mocks.recalculate.mockResolvedValueOnce({
      tournaments: [updatedBundle], "rating-replay-history": { checkpoints }, "rating-state": ratingState,
    });
    mocks.statistics.mockResolvedValueOnce({ statistics, "statistics-input-updates": [] });
    mocks.assets.mockResolvedValueOnce({ files: { "/data/tournaments/2026-01/demo-tournament.json": "{}" } });

    const originalInputs = structuredClone(withCachedInput["statistics-inputs"]);
    const result = await simulate(withCachedInput);
    expect(mocks.statistics).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      cached: originalInputs, bundles: [updatedBundle],
    }));
    expect(withCachedInput["statistics-inputs"]).toEqual(originalInputs);
    expect(result).toMatchObject({ "expected-revision": 8, statistics });
  });

  it.each([
    { label: "大会の旧リビジョン", rows: [{ ...cachedInput, revision: 3 }] },
    { label: "開催日の修正前", rows: [{ ...cachedInput, "held-on": "2026-01-02" }] },
    { label: "作成日時が異なる", rows: [{ ...cachedInput, "created-at": "2026-01-01T00:00:00Z" }] },
    { label: "統計入力の形式版が異なる", rows: [{ ...cachedInput, version: 2 }] },
    { label: "同じ大会が重複", rows: [cachedInput, cachedInput] },
    { label: "対象外の大会", rows: [{ ...cachedInput, "tournament-id": "unrelated" }] },
    { label: "入力が欠落", rows: [] },
  ])("過去大会の統計入力が原本と合わなければ再利用しない: $label", async ({ rows }) => {
    await expect(simulate({ ...withCachedInput, "statistics-inputs": rows }))
      .rejects.toThrow("軽量計算入力の大会一覧が一致しません。");
    expect(mocks.recalculate).not.toHaveBeenCalled();
    expect(mocks.statistics).not.toHaveBeenCalled();
    expect(mocks.assets).not.toHaveBeenCalled();
  });
});
