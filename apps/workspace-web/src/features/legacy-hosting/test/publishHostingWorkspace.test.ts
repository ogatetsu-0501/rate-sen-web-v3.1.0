import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { STATIC_DATA_PATHS } from "@shared/constants";
import type { PartsData, PrivateDataKeyDocument, PublicStatisticsData, RatingStateDocument } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { buildStaticDataFiles } from "@core/static-data";
import { ensurePrivateDataKeyDocument } from "@workspace/lib/firebase";
import { recalculateWorkspaceInWorker } from "@workspace/lib/workspaceWorkerClient";
import { deployStaticDataToHosting } from "../hostingPublisher";
import { prepareTournamentStaticRepublishFiles } from "../tournamentStaticRepublish";
import { publishHostingWorkspace } from "../publishHostingWorkspace";

// 実際の鍵取得・Worker計算・配備は行わず、分離した処理の接続を検証します。
vi.mock("@core/static-data", async (importOriginal) => ({
  ...await importOriginal<typeof import("@core/static-data")>(),
  buildStaticDataFiles: vi.fn(),
}));
vi.mock("@workspace/lib/firebase", () => ({ ensurePrivateDataKeyDocument: vi.fn() }));
vi.mock("@workspace/lib/workspaceWorkerClient", () => ({ recalculateWorkspaceInWorker: vi.fn() }));
vi.mock("../hostingPublisher", () => ({ deployStaticDataToHosting: vi.fn() }));
vi.mock("../tournamentStaticRepublish", () => ({ prepareTournamentStaticRepublishFiles: vi.fn() }));

const ratingState: RatingStateDocument = {
  version: 1, "last-tournament-id": "", "updated-at": "", players: {},
};
const data: WorkspaceData = { players: [], tournaments: [], notices: [], "rating-state": ratingState };
const partsData: PartsData = { version: 1, "updated-at": "", categories: [], parts: [] };
const keyDocument: PrivateDataKeyDocument = { "active-key-id": "test", keys: {}, "updated-at": "" };
const statistics: PublicStatisticsData = {
  version: 1, "generated-at": "", settings: { tournament: 5, month: 5, cumulative: 5 },
  tournaments: [], months: [], cumulative: null,
};
const onProgress = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "");
  vi.mocked(ensurePrivateDataKeyDocument).mockResolvedValue(keyDocument);
  vi.mocked(buildStaticDataFiles).mockResolvedValue({ [STATIC_DATA_PATHS.tournamentIndex]: "index" });
  vi.mocked(deployStaticDataToHosting).mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

it("全体公開は既存レートを利用し、お知らせと統計を追加する", async () => {
  const result = await publishHostingWorkspace({ data, partsData, accessToken: "dummy", onProgress, kind: "all", statistics });
  expect(result).toEqual({ publishData: data, ratingState });
  expect(recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  expect(buildStaticDataFiles).toHaveBeenCalledWith(data.players, data.tournaments, partsData, ratingState, keyDocument);
  expect(prepareTournamentStaticRepublishFiles).not.toHaveBeenCalled();
  expect(deployStaticDataToHosting).toHaveBeenCalledWith(expect.objectContaining({
    [STATIC_DATA_PATHS.tournamentIndex]: "index",
    [STATIC_DATA_PATHS.notices]: expect.any(String),
    [STATIC_DATA_PATHS.statistics]: JSON.stringify(statistics),
  }), "dummy", onProgress);
  const files = vi.mocked(deployStaticDataToHosting).mock.calls[0][0];
  expect(JSON.parse(files[STATIC_DATA_PATHS.notices]).notices).toEqual([]);
});

it("大会のみ再公開ではレート未作成時に計算し、確定済みの他JSONを保持する", async () => {
  const initial: WorkspaceData = { ...data, "rating-state": null };
  vi.mocked(recalculateWorkspaceInWorker).mockResolvedValue(data);
  const preserved = { [STATIC_DATA_PATHS.tournamentIndex]: "index", [STATIC_DATA_PATHS.notices]: "original-notices" };
  vi.mocked(prepareTournamentStaticRepublishFiles).mockResolvedValue(preserved);
  await publishHostingWorkspace({ data: initial, partsData, accessToken: "dummy", onProgress, kind: "tournaments" });
  expect(recalculateWorkspaceInWorker).toHaveBeenCalledWith(initial);
  expect(prepareTournamentStaticRepublishFiles).toHaveBeenCalledWith({ [STATIC_DATA_PATHS.tournamentIndex]: "index" });
  expect(deployStaticDataToHosting).toHaveBeenCalledWith(preserved, "dummy", onProgress);
});

it("現行接続時には旧公開用の鍵取得・計算・配備を行わない", async () => {
  vi.stubEnv("VITE_CLOUDFLARE_DATA_PREVIEW_API_BASE_URL", "https://example.workers.dev");
  await expect(publishHostingWorkspace({ data, partsData, accessToken: "dummy", onProgress, kind: "all", statistics })).rejects.toThrow("旧Hostingへ公開できません");
  expect(ensurePrivateDataKeyDocument).not.toHaveBeenCalled();
  expect(recalculateWorkspaceInWorker).not.toHaveBeenCalled();
  expect(buildStaticDataFiles).not.toHaveBeenCalled();
  expect(deployStaticDataToHosting).not.toHaveBeenCalled();
});
