import { useCallback, useEffect, useRef, useState } from "react";
import {
  emptyStatisticsData,
  isPublicDataCacheFresh,
  readPublicDataCache,
  refreshPublicData,
  retryPublicStatistics,
  withPublicStatistics,
  type PublicDataBundle,
} from "../lib/publicData";

const EMPTY_PUBLIC_DATA: PublicDataBundle = {
  players: { version: 1, "generated-at": "", players: [] },
  ranking: [],
  "rating-state": { version: 1, "last-tournament-id": "", "updated-at": "", players: {} },
  parts: { version: 1, "updated-at": "", categories: [], parts: [] },
  tournaments: { version: 1, "generated-at": "", tournaments: [] },
  notices: { version: 1, "generated-at": "", notices: [] },
  statistics: emptyStatisticsData(),
};

interface PublicPageState {
  publicData: PublicDataBundle;
  hasPublicData: boolean;
  isLoadingData: boolean;
  isRefreshing: boolean;
  dataError: string;
  startupLoad: "all" | "statistics" | "none";
}

/** 復元した公開データを表示し、必要なときだけ同じキャッシュを基準に更新する。 */
export function usePublicPageData() {
  const didStart = useRef(false);
  const [isRetryingStatistics, setIsRetryingStatistics] = useState(false);
  const [state, setState] = useState<PublicPageState>(() => {
    const cache = readPublicDataCache();
    let startupLoad: PublicPageState["startupLoad"] = "none";
    if (!cache || !isPublicDataCacheFresh(cache)) startupLoad = "all";
    else if (cache.data.statisticsUnavailable === true) startupLoad = "statistics";
    return {
      publicData: cache?.data ?? EMPTY_PUBLIC_DATA,
      hasPublicData: !!cache,
      isLoadingData: !cache,
      isRefreshing: false,
      dataError: "",
      startupLoad,
    };
  });

  const updatePublicData = useCallback(async (isManualRefresh: boolean): Promise<void> => {
    setState((current) => ({
      ...current, dataError: "",
      isLoadingData: !current.hasPublicData, isRefreshing: isManualRefresh || current.isRefreshing,
    }));
    try {
      const publicData = await refreshPublicData();
      setState((current) => ({
        ...current,
        publicData: publicData.statisticsUnavailable === true && current.publicData.statistics["generated-at"]
          ? { ...publicData, statistics: current.publicData.statistics }
          : publicData,
        hasPublicData: true, isLoadingData: false, isRefreshing: false,
      }));
    } catch (error) {
      const dataError = error instanceof Error ? error.message : "公開データを取得できませんでした。";
      setState((current) => ({ ...current, dataError, isLoadingData: false, isRefreshing: false }));
    }
  }, []);

  const updateStatistics = useCallback(async (): Promise<void> => {
    setIsRetryingStatistics(true);
    try {
      const statistics = await retryPublicStatistics();
      if (statistics) {
        setState(current => ({ ...current, publicData: withPublicStatistics(current.publicData, statistics) }));
      }
    } finally {
      setIsRetryingStatistics(false);
    }
  }, []);

  const { publicData, hasPublicData, isLoadingData, isRefreshing, dataError, startupLoad } = state;
  useEffect(() => {
    if (didStart.current) return;
    didStart.current = true;
    if (startupLoad === "all") void updatePublicData(false);
    else if (startupLoad === "statistics") void updateStatistics();
  }, [startupLoad, updatePublicData, updateStatistics]);

  return { publicData, hasPublicData, isLoadingData, isRefreshing, dataError, updatePublicData, isRetryingStatistics, updateStatistics };
}
