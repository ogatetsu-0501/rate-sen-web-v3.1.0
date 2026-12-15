import { formErrorMessage } from "@shared/formErrorMessage";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  emptyStatisticsData,
  isPublicDataCacheFresh,
  loadPublicPlayers,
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

type PublicDataLoad =
  | { status: "waiting" | "ready" }
  | { status: "loading"; manual: boolean }
  | { status: "failed"; error: string };

interface PublicPageState {
  publicData: PublicDataBundle;
  // 古い表示を残した再取得が可能なため、表示できるデータの有無は取得状態とは別に保持する。
  hasPublicData: boolean;
  load: PublicDataLoad;
  startupCachedAt: number | null;
}

/** 復元した公開データを表示し、必要なときだけ同じキャッシュを基準に更新する。 */
export function usePublicPageData(shouldLoad = true, toolsOnly = false) {
  const didStart = useRef(false);
  const didStartTools = useRef(false);
  const rosterVersion = useRef(0);
  const [tools, setTools] = useState<{ players?: PublicDataBundle["players"]; error?: string }>({});
  const retryTools = useCallback(async () => {
    const version = ++rosterVersion.current;
    setTools({});
    try {
      const players = await loadPublicPlayers();
      if (version === rosterVersion.current) setTools({ players });
    } catch (error) {
      if (version === rosterVersion.current) setTools({ error: formErrorMessage(error, "公開選手一覧を取得できませんでした。") });
    }
  }, []);
  const [isRetryingStatistics, setIsRetryingStatistics] = useState(false);
  const [state, setState] = useState<PublicPageState>(() => {
    const cache = readPublicDataCache();
    return {
      publicData: cache?.data ?? EMPTY_PUBLIC_DATA,
      hasPublicData: !!cache,
      load: { status: cache ? "ready" : "waiting" },
      startupCachedAt: cache?.["cached-at"] ?? null,
    };
  });

  const updatePublicData = useCallback(async (isManualRefresh: boolean): Promise<void> => {
    setState((current) => ({
      ...current,
      load: { status: "loading", manual: isManualRefresh || (current.load.status === "loading" && current.load.manual) },
    }));
    try {
      const publicData = await refreshPublicData();
      rosterVersion.current++;
      setTools({});
      setState((current) => ({
        ...current,
        publicData: publicData.statisticsUnavailable === true && current.publicData.statistics["generated-at"]
          ? { ...publicData, statistics: current.publicData.statistics }
          : publicData,
        hasPublicData: true,
        load: { status: "ready" },
      }));
    } catch (error) {
      const message = formErrorMessage(error, "公開データを取得できませんでした。");
      setState((current) => ({ ...current, load: { status: "failed", error: message } }));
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

  const { publicData, hasPublicData, load, startupCachedAt } = state;
  const isLoadingData = !hasPublicData && (load.status === "waiting" || load.status === "loading");
  const isRefreshing = load.status === "loading" && load.manual;
  const dataError = load.status === "failed" ? load.error : "";
  useEffect(() => {
    if (toolsOnly) {
      if (didStartTools.current || load.status === "loading") return;
      didStartTools.current = true;
      const hasFreshRoster = hasPublicData && (
        (didStart.current && load.status === "ready")
        || (startupCachedAt !== null && isPublicDataCacheFresh({ "cached-at": startupCachedAt, data: publicData }))
      );
      if (!hasFreshRoster) void retryTools();
      return;
    }
    if (!shouldLoad || didStart.current) return;
    didStart.current = true;
    // 静的ページで待機している間に期限が過ぎる場合があるため、取得開始時点で判定する。
    if (startupCachedAt === null || !isPublicDataCacheFresh({ "cached-at": startupCachedAt, data: publicData })) {
      void updatePublicData(false);
    } else if (publicData.statisticsUnavailable === true) {
      void updateStatistics();
    }
  }, [toolsOnly, retryTools, shouldLoad, startupCachedAt, hasPublicData, load.status, publicData, updatePublicData, updateStatistics]);

  const toolsRoster = {
    players: tools.players ?? (hasPublicData ? publicData.players : undefined),
    error: tools.error,
    retry: retryTools,
  };
  return { toolsRoster, publicData, hasPublicData, isLoadingData, isRefreshing, dataError, updatePublicData, isRetryingStatistics, updateStatistics };
}
