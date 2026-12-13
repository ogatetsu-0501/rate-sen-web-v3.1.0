import type { PartsData } from "@shared/types";
import type { WorkspaceData } from "@workspace/types/workspaceType";
import type { StatisticsDraftState } from "@workspace/features/statistics/types";
import type { HostingWorkspacePublicationResult } from "./types";

interface LegacyHostingActionsOptions {
  data: WorkspaceData;
  partsData: PartsData | null;
  unsyncedPlayerIds: readonly string[];
  statisticsDraft: StatisticsDraftState | null;
  currentStatisticsSourceKey: string;
  assertCanManageGlobal: () => void;
  setIsBusy: (value: boolean) => void;
  setError: (message: string) => void;
  onPublished: (result: HostingWorkspacePublicationResult) => void;
}

/** 旧Hostingの操作だけを扱います。現行方式の接続や公開処理には関与しません。 */
export function createLegacyHostingActions({
  data, partsData, unsyncedPlayerIds, statisticsDraft, currentStatisticsSourceKey,
  assertCanManageGlobal, setIsBusy, setError, onPublished,
}: LegacyHostingActionsOptions) {
  async function handleRepublishTournamentStaticData(
    accessToken: string,
    onProgress: (message: string) => void,
  ) {
    assertCanManageGlobal();
    if (!partsData) {
      throw new Error("パーツマスターを読み込めていません。");
    }
    if (unsyncedPlayerIds.length) {
      throw new Error("選手変更をFirestoreへ反映してから大会データを再公開してください。");
    }

    setIsBusy(true);
    setError("");
    try {
      const { publishHostingWorkspace } = await import("./publishHostingWorkspace");
      await publishHostingWorkspace({ data, partsData, accessToken, onProgress, kind: "tournaments" });
    } finally {
      setIsBusy(false);
    }
  }

  async function handlePublishStaticData(
    accessToken: string,
    onProgress: (message: string) => void,
  ) {
    assertCanManageGlobal();
    if (!partsData) {
      throw new Error("パーツマスターを読み込めていません。");
    }
    if (unsyncedPlayerIds.length) {
      throw new Error("選手変更をFirestoreへ反映してから公開してください。");
    }
    if (!statisticsDraft) {
      throw new Error("「統計」で公開用統計データを生成してから公開してください。");
    }
    if (statisticsDraft["source-key"] !== currentStatisticsSourceKey) {
      throw new Error("大会・採用ベイ・結果・パーツが統計生成後に変更されています。統計を再生成してください。");
    }
    setIsBusy(true);
    setError("");
    try {
      const { publishHostingWorkspace } = await import("./publishHostingWorkspace");
      const result = await publishHostingWorkspace({
        data, partsData, accessToken, onProgress, kind: "all", statistics: statisticsDraft.data,
      });
      onPublished(result);
    } finally {
      setIsBusy(false);
    }
  }

  return { handleRepublishTournamentStaticData, handlePublishStaticData };
}
