import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PartsData, PublicStatisticsData } from "@shared/types";
import { generateStatisticsInWorker } from "@workspace/lib/workspaceWorkerClient";
import { generateWorkspaceStatisticsDraft } from "../generateWorkspaceStatisticsDraft";
import { loadStatisticsDraft, saveStatisticsDraft } from "../statisticsStore";

vi.mock("@workspace/lib/workspaceWorkerClient", () => ({ generateStatisticsInWorker: vi.fn() }));
vi.mock("@shared/date", () => ({ currentTimestamp: () => "2026-12-08T00:00:00Z" }));

const parts: PartsData = { version: 1, "updated-at": "fixture-parts", categories: [], parts: [] };
const settings = { tournament: 1, month: 5, cumulative: 10 };
const statistics: PublicStatisticsData = {
  version: 1, "generated-at": "", settings, tournaments: [], months: [], cumulative: null,
};

describe("管理画面の公開統計下書き", () => {
  const previousDraft = { "source-key": "earlier-parts", data: { ...statistics, "generated-at": "before" } };

  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    saveStatisticsDraft(previousDraft);
  });
  afterEach(() => localStorage.clear());

  it("計算が終わるまで既存下書きを保持し、成功後に計算元と結果を一緒に保存する", async () => {
    let complete!: (value: PublicStatisticsData) => void;
    vi.mocked(generateStatisticsInWorker).mockReturnValue(new Promise(resolve => { complete = resolve; }));
    const pending = generateWorkspaceStatisticsDraft([], parts, settings);
    expect(generateStatisticsInWorker).toHaveBeenCalledWith([], parts, settings, "2026-12-08T00:00:00Z");
    expect(loadStatisticsDraft()).toEqual(previousDraft);

    complete(statistics);
    const result = await pending;
    expect(result).toEqual({ "source-key": "fixture-parts", data: statistics });
    expect(loadStatisticsDraft()).toEqual(result);
  });

  it("計算エラー時に以前の統計下書きを上書きしない", async () => {
    vi.mocked(generateStatisticsInWorker).mockRejectedValue(new Error("fixture calculation"));
    await expect(generateWorkspaceStatisticsDraft([], parts, settings)).rejects.toThrow("fixture calculation");
    expect(loadStatisticsDraft()).toEqual(previousDraft);
  });
});
