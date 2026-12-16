import { workspaceEmptyParts } from "@workspace/test/fixtures/workspaceParts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PartsData, PublicStatisticsData, TournamentRecord } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { generateStatisticsInWorker } from "@workspace/lib/workspaceWorkerClient";
import { generateWorkspaceStatisticsDraft } from "../generateWorkspaceStatisticsDraft";
import { loadStatisticsDraft, saveStatisticsDraft, statisticsSourceKey } from "../statisticsStore";
import { emptyStatisticsDraftData } from "./fixtures/emptyStatisticsDraftData";

vi.mock("@workspace/lib/workspaceWorkerClient", () => ({ generateStatisticsInWorker: vi.fn() }));
vi.mock("@shared/date", () => ({ currentTimestamp: () => "2026-12-08T00:00:00Z" }));

const parts: PartsData = workspaceEmptyParts("fixture-parts");
const statistics = emptyStatisticsDraftData();
const { settings } = statistics;

describe("管理画面の公開統計下書き", () => {
  const previousDraft = { "source-key": "earlier-parts", data: { ...statistics, "generated-at": "before" } };

  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    saveStatisticsDraft(previousDraft);
  });
  afterEach(() => localStorage.clear());

  it.each([true, { ...statistics, months: null }, { ...statistics, settings: { ...settings, month: "5" } }])(
    "壊れた端末キャッシュを生成済み統計として復元しない: %j",
    data => {
      localStorage.setItem("rate-sen-statistics-draft-v1", JSON.stringify({ "source-key": "earlier-parts", data }));
      expect(loadStatisticsDraft()).toBeNull();
    },
  );

  it("計算元と結果を一緒に返し、端末への書込みは行わない", async () => {
    let complete!: (value: PublicStatisticsData) => void;
    vi.mocked(generateStatisticsInWorker).mockReturnValue(new Promise(resolve => { complete = resolve; }));
    const pending = generateWorkspaceStatisticsDraft([], parts, settings);
    expect(generateStatisticsInWorker).toHaveBeenCalledWith([], parts, settings, "2026-12-08T00:00:00Z");
    expect(loadStatisticsDraft()).toEqual(previousDraft);

    complete(statistics);
    const result = await pending;
    expect(result).toEqual({ "source-key": "fixture-parts", data: statistics });
    expect(loadStatisticsDraft()).toEqual(previousDraft);
  });

  it("計算エラー時に以前の統計下書きを上書きしない", async () => {
    vi.mocked(generateStatisticsInWorker).mockRejectedValue(new Error("fixture calculation"));
    await expect(generateWorkspaceStatisticsDraft([], parts, settings)).rejects.toThrow("fixture calculation");
    expect(loadStatisticsDraft()).toEqual(previousDraft);
  });

  const timestamp = "2026-12-08T00:00:00Z";
  function fixtureBundle(id: string, overrides: Partial<TournamentRecord> = {}): TournamentBundle {
    return {
      tournament: {
        "tournament-id": id, "tournament-name": "合成大会", "held-on": "2026-12-08",
        "participant-ids": [], "preliminary-league-count": 1, "preliminary-match-count": 1,
        "finals-advance-mode": "standard", "preliminary-groups": {}, "group-janken-orders": {},
        "confirmed-preliminary-rankings": {}, "preliminary-finalized-at": timestamp,
        "placement-player-ids": [], "bey-entries": {}, "finalized-at": timestamp,
        "created-at": timestamp, "updated-at": timestamp, revision: 2, ...overrides,
      },
      matches: [],
    };
  }

  it("算出した統計の計算元は大会の表示順や未確定大会だけが変わっても一致する", async () => {
    const first = fixtureBundle("demo-first");
    const second = fixtureBundle("demo-second");
    const unfinished = fixtureBundle("demo-unfinished", { "finalized-at": "" });
    vi.mocked(generateStatisticsInWorker).mockResolvedValueOnce(statistics);

    const result = await generateWorkspaceStatisticsDraft([first, second], parts, settings);

    const storedKey = result["source-key"];
    expect(storedKey).toBe(statisticsSourceKey([second, unfinished, first], parts));
    expect(storedKey).toContain("demo-first");
    expect(storedKey).toContain("demo-second");
    expect(storedKey).not.toContain("demo-unfinished");
  });

  it.each([
    { label: "大会の版が変わる", changed: [fixtureBundle("demo", { revision: 3 })], parts },
    { label: "大会の更新時刻だけ変わる", changed: [fixtureBundle("demo", { "updated-at": "2026-12-09T00:00:00Z" })], parts },
    { label: "大会が消える", changed: [], parts },
    { label: "別の大会が確定する", changed: [fixtureBundle("demo"), fixtureBundle("second")], parts },
    { label: "パーツの更新時刻が変わる", changed: [fixtureBundle("demo")], parts: { ...parts, "updated-at": "new-parts" } },
  ])("以前の統計と一致しない計算元を識別する: $label", async ({ changed, parts: changedParts }) => {
    vi.mocked(generateStatisticsInWorker).mockResolvedValueOnce(statistics);
    const result = await generateWorkspaceStatisticsDraft([fixtureBundle("demo")], parts, settings);

    expect(statisticsSourceKey(changed, changedParts)).not.toBe(result["source-key"]);
    expect(loadStatisticsDraft()).toEqual(previousDraft);
  });

  it("壊れた端末内の統計下書きは読み込まず、保存値は消さない", () => {
    const key = "rate-sen-statistics-draft-v1";
    localStorage.setItem(key, "{malformed");
    expect(loadStatisticsDraft()).toBeNull();
    expect(localStorage.getItem(key)).toBe("{malformed");
  });
});
