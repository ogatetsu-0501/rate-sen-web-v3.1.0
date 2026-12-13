import { afterEach, expect, it, vi } from "vitest";
import type { PartsData, PublicStatisticsData, RatingStateDocument } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import { createLegacyHostingActions } from "../createLegacyHostingActions";
import { publishHostingWorkspace } from "../publishHostingWorkspace";

vi.mock("../publishHostingWorkspace", () => ({ publishHostingWorkspace: vi.fn() }));
const deploy = vi.mocked(publishHostingWorkspace);
const data: WorkspaceData = { players: [], tournaments: [], notices: [], "rating-state": null };
const partsData: PartsData = { version: 1, "updated-at": "", categories: [], parts: [] };
const statistics: PublicStatisticsData = {
  version: 1, "generated-at": "", settings: { tournament: 10, month: 10, cumulative: 10 },
  tournaments: [], months: [], cumulative: null,
};
const ratingState: RatingStateDocument = { version: 1, "last-tournament-id": "", "updated-at": "", players: {} };
const fakeToken = "fixture-not-a-token";
const result = { publishData: data, ratingState };

function setup(overrides: Partial<Parameters<typeof createLegacyHostingActions>[0]> = {}) {
  const trace: string[] = [];
  const props = {
    data, partsData, unsyncedPlayerIds: [],
    statisticsDraft: { "source-key": "fixture", data: statistics }, currentStatisticsSourceKey: "fixture",
    assertCanManageGlobal: vi.fn(() => { trace.push("permission"); }),
    setIsBusy: vi.fn(value => { trace.push("busy:" + value); }),
    setError: vi.fn(message => { trace.push("error:" + message); }),
    onPublished: vi.fn(() => { trace.push("applied"); }),
  };
  const actions = createLegacyHostingActions({ ...props, ...overrides });
  return { actions, props, trace };
}

afterEach(() => deploy.mockReset());

it("統計の元データが古ければ全体公開だけを止め、大会のみなら確定済みの他データに触れない", async () => {
  const { actions, props, trace } = setup({ currentStatisticsSourceKey: "fixture-new" });
  await expect(actions.handlePublishStaticData(fakeToken, vi.fn())).rejects.toThrow("統計を再生成してください");
  expect(deploy).not.toHaveBeenCalled();
  expect(trace).toEqual(["permission"]);
  trace.length = 0;
  const onProgress = vi.fn();
  deploy.mockImplementationOnce(async () => { trace.push("tournaments"); return result; });
  await actions.handleRepublishTournamentStaticData(fakeToken, onProgress);
  expect(deploy).toHaveBeenCalledExactlyOnceWith({ data, partsData, accessToken: fakeToken, onProgress, kind: "tournaments" });
  expect(props.onPublished).not.toHaveBeenCalled();
  expect(trace).toEqual(["permission", "busy:true", "error:", "tournaments", "busy:false"]);
});

it("全体公開の成功時だけ返ったデータを反映し、最後に処理中表示を解除する", async () => {
  const { actions, props, trace } = setup();
  const onProgress = vi.fn();
  deploy.mockImplementationOnce(async () => { trace.push("all"); return result; });
  await actions.handlePublishStaticData(fakeToken, onProgress);
  expect(deploy).toHaveBeenCalledExactlyOnceWith({ data, partsData, accessToken: fakeToken, onProgress, kind: "all", statistics });
  expect(props.onPublished).toHaveBeenCalledExactlyOnceWith(result);
  expect(trace).toEqual(["permission", "busy:true", "error:", "all", "applied", "busy:false"]);
});

it.each(["all", "tournaments"] as const)("%sが失敗しても古い表示を上書きしない", async (kind) => {
  const { actions, props, trace } = setup();
  deploy.mockRejectedValueOnce(new Error("合成の公開エラー"));
  const action = kind === "all" ? actions.handlePublishStaticData : actions.handleRepublishTournamentStaticData;
  await expect(action(fakeToken, vi.fn())).rejects.toThrow("合成の公開エラー");
  expect(props.onPublished).not.toHaveBeenCalled();
  expect(trace).toEqual(["permission", "busy:true", "error:", "busy:false"]);
});

it.each(["all", "tournaments"] as const)("%sは権限、パーツ、未反映の選手の順で開始を拒否する", async (kind) => {
  const permission = vi.fn(() => { throw new Error("合成の権限拒否"); });
  const invoke = (actions: ReturnType<typeof createLegacyHostingActions>) =>
    (kind === "all" ? actions.handlePublishStaticData : actions.handleRepublishTournamentStaticData)(fakeToken, vi.fn());
  await expect(invoke(setup({ partsData: null, assertCanManageGlobal: permission }).actions)).rejects.toThrow("合成の権限拒否");
  await expect(invoke(setup({ partsData: null, unsyncedPlayerIds: ["fixture"] }).actions)).rejects.toThrow("パーツマスター");
  await expect(invoke(setup({ unsyncedPlayerIds: ["fixture"], statisticsDraft: null }).actions)).rejects.toThrow("選手変更をFirestoreへ反映");
  expect(deploy).not.toHaveBeenCalled();
});

it("全体公開は統計下書きがなければ開始せず、処理中表示も出さない", async () => {
  const { actions, trace } = setup({ statisticsDraft: null });
  await expect(actions.handlePublishStaticData(fakeToken, vi.fn())).rejects.toThrow("公開用統計データを生成");
  expect(deploy).not.toHaveBeenCalled();
  expect(trace).toEqual(["permission"]);
});
