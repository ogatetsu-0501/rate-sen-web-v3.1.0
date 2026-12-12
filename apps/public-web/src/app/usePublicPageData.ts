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
  startupCachedAt: number | null;
}

/** 復元した公開データを表示し、必要なときだけ同じキャッシュを基準に更新する。 */
export function usePublicPageData(shouldLoad = true) {
  const didStart = useRef(false);
  const [isRetryingStatistics, setIsRetryingStatistics] = useState(false);
  const [state, setState] = useState<PublicPageState>(() => {
    const cache = readPublicDataCache();
    return {
      publicData: cache?.data ?? EMPTY_PUBLIC_DATA,
      hasPublicData: !!cache,
      isLoadingData: !cache,
      isRefreshing: false,
      dataError: "",
      startupCachedAt: cache?.["cached-at"] ?? null,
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

  const { publicData, hasPublicData, isLoadingData, isRefreshing, dataError, startupCachedAt } = state;
  useEffect(() => {
    if (!shouldLoad || didStart.current) return;
    didStart.current = true;
    // 静的ページで待機している間に期限が過ぎる場合があるため、取得開始時点で判定する。
    if (startupCachedAt === null || !isPublicDataCacheFresh({ "cached-at": startupCachedAt, data: publicData })) {
      void updatePublicData(false);
    } else if (publicData.statisticsUnavailable === true) {
      void updateStatistics();
    }
  }, [shouldLoad, startupCachedAt, publicData, updatePublicData, updateStatistics]);

  return { publicData, hasPublicData, isLoadingData, isRefreshing, dataError, updatePublicData, isRetryingStatistics, updateStatistics };
}
