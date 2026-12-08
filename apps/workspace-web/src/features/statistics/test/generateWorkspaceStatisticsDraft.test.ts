import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PartsData, PublicStatisticsData } from "@shared/types";
import { generateStatisticsInWorker } from "@workspace/lib/workspaceWorkerClient";
import { generateWorkspaceStatisticsDraft } from "../generateWorkspaceStatisticsDraft";
import { saveStatisticsDraft, statisticsSourceKey } from "../statisticsStore";

vi.mock("@workspace/lib/workspaceWorkerClient", () => ({ generateStatisticsInWorker: vi.fn() }));
vi.mock("../statisticsStore", () => ({ saveStatisticsDraft: vi.fn(), statisticsSourceKey: vi.fn() }));
vi.mock("@shared/date", () => ({ currentTimestamp: () => "2026-12-08T00:00:00Z" }));

const parts: PartsData = { version: 1, "updated-at": "", categories: [], parts: [] };
const settings = { tournament: 1, month: 5, cumulative: 10 };
const statistics: PublicStatisticsData = {
  version: 1, "generated-at": "", settings, tournaments: [], months: [], cumulative: null,
};

describe("管理画面の公開統計下書き", () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it("計算元の識別子と生成結果を一緒に保存する", async () => {
    vi.mocked(statisticsSourceKey).mockReturnValue("fixture-key");
    vi.mocked(generateStatisticsInWorker).mockResolvedValue(statistics);
    const result = await generateWorkspaceStatisticsDraft([], parts, settings);
    expect(statisticsSourceKey).toHaveBeenCalledWith([], parts);
    expect(generateStatisticsInWorker).toHaveBeenCalledWith([], parts, settings, "2026-12-08T00:00:00Z");
    expect(result).toEqual({ "source-key": "fixture-key", data: statistics });
    expect(saveStatisticsDraft).toHaveBeenCalledWith(result);
  });

  it("計算エラー時に以前の統計下書きを上書きしない", async () => {
    vi.mocked(generateStatisticsInWorker).mockRejectedValue(new Error("fixture calculation"));
    await expect(generateWorkspaceStatisticsDraft([], parts, settings)).rejects.toThrow("fixture calculation");
    expect(saveStatisticsDraft).not.toHaveBeenCalled();
  });
});
