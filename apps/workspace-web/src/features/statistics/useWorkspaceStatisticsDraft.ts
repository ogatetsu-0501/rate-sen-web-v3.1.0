import { formErrorMessage } from "@workspace/lib/formErrorMessage";
import { useMemo, useState } from "react";
import type { PartsData, StatisticsTopNSettings } from "@shared/types";
import type { TournamentBundle } from "@workspace/types/workspaceType";
import { generateWorkspaceStatisticsDraft } from "./generateWorkspaceStatisticsDraft";
import { loadStatisticsDraft, saveStatisticsDraft, statisticsSourceKey } from "./statisticsStore";

interface WorkspaceStatisticsDraftOptions {
  tournaments: TournamentBundle[];
  partsData: PartsData | null;
  captureCurrentCalculation: () => () => boolean;
  assertCanManageGlobal: () => void;
  setIsBusy: (value: boolean) => void;
  setError: (message: string) => void;
  setStatus: (message: string) => void;
}

/** 統計の計算と端末下書きだけを担当し、確定・公開操作は呼び出し元に残します。 */
export function useWorkspaceStatisticsDraft({
  tournaments, partsData, captureCurrentCalculation, assertCanManageGlobal, setIsBusy, setError, setStatus,
}: WorkspaceStatisticsDraftOptions) {
  const [statisticsDraft, setStatisticsDraft] = useState(loadStatisticsDraft);
  const currentStatisticsSourceKey = useMemo(() => {
    return partsData ? statisticsSourceKey(tournaments, partsData) : "";
  }, [tournaments, partsData]);

  async function handleGenerateStatistics(settings: StatisticsTopNSettings) {
    assertCanManageGlobal();
    if (!partsData) {
      setError("パーツマスターを読み込めていません。");
      return;
    }
    const isCurrentCalculation = captureCurrentCalculation();
    setIsBusy(true);
    setError("");
    setStatus("");
    try {
      const draft = await generateWorkspaceStatisticsDraft(tournaments, partsData, settings);
      // 再読込やログアウト後は、古い計算で端末の下書きを上書きしません。
      if (!isCurrentCalculation()) return;
      saveStatisticsDraft(draft);
      setStatisticsDraft(draft);
      setStatus("公開用の統計データを生成しました。「公開」からHostingへ反映できます。");
    } catch (caughtError) {
      if (!isCurrentCalculation()) return;
      setError(formErrorMessage(caughtError, "統計データを生成できませんでした。"));
    } finally {
      setIsBusy(false);
    }
  }

  return { statisticsDraft, currentStatisticsSourceKey, handleGenerateStatistics };
}
