import { formErrorMessage } from "@shared/formErrorMessage";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  emptyStatisticsData,
  isPublicDataCacheFresh,
  loadPublicNotices,
  loadPublicPlayers,
  readPublicDataCache,
  refreshPublicData,
  retryPublicStatistics,
  withPublicStatistics,
} from "../lib/publicData";
import type { PublicDataBundle } from "../lib/publicData";

const PUBLIC_DATA_LOAD_ERROR = "公開データを取得できませんでした。";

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
  newsLoad?: PublicDataLoad;
}

type PublicDataScope = "bundle" | "tools" | "news" | "guest-statistics";

/** 復元した公開データを表示し、必要なときだけ同じキャッシュを基準に更新する。 */
export function usePublicPageData(shouldLoad = true, scope: PublicDataScope = "bundle") {
  const isToolsOnly = scope === "tools";
  const isNewsOnly = scope === "news";
  const isGuestStatisticsOnly = scope === "guest-statistics";
  const didStart = useRef(false);
  const didStartStatistics = useRef(false);
  const [hasStatisticsResponse, setHasStatisticsResponse] = useState(false);
  const didStartNews = useRef(false);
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

  // お知らせだけ成功しても、ランキング等の取得完了やキャッシュ更新とは扱わない。
  const updateNews = useCallback(async (manual: boolean) => {
    setState(current => ({ ...current, newsLoad: { status: "loading", manual } }));
    try {
      const notices = await loadPublicNotices();
      setState(current => current.newsLoad?.status !== "loading" ? current : {
        ...current, publicData: { ...current.publicData, notices }, newsLoad: { status: "ready" },
      });
    } catch (error) {
      const message = formErrorMessage(error, PUBLIC_DATA_LOAD_ERROR);
      setState(current => current.newsLoad?.status !== "loading" ? current : {
        ...current, newsLoad: { status: "failed", error: message },
      });
    }
  }, []);

  const updatePublicData = useCallback(async (isManualRefresh: boolean): Promise<void> => {
    didStart.current = true;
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
        newsLoad: undefined,
        load: { status: "ready" },
      }));
    } catch (error) {
      const message = formErrorMessage(error, PUBLIC_DATA_LOAD_ERROR);
      setState((current) => ({ ...current, load: { status: "failed", error: message } }));
    }
  }, []);

  const updateStatistics = useCallback(async (): Promise<void> => {
    setIsRetryingStatistics(true);
    try {
      const statistics = await retryPublicStatistics();
      setState(current => ({
        ...current,
        publicData: statistics
          ? withPublicStatistics(current.publicData, statistics)
          : { ...current.publicData, statisticsUnavailable: true },
      }));
      setHasStatisticsResponse(true);
    } finally {
      setIsRetryingStatistics(false);
    }
  }, []);

  const { publicData, hasPublicData, load, startupCachedAt } = state;
  const hasPageData = hasPublicData || (isNewsOnly && state.newsLoad?.status === "ready")
    || (isGuestStatisticsOnly && hasStatisticsResponse);
  const newsLoad = isNewsOnly && (load.status === "waiting" || load.status === "ready") ? state.newsLoad : undefined;
  const pageLoad = newsLoad ?? load;
  const isLoadingData = !hasPageData && (pageLoad.status === "waiting" || pageLoad.status === "loading");
  const isRefreshing = pageLoad.status === "loading" && pageLoad.manual;
  const dataError = pageLoad.status === "failed" ? pageLoad.error : "";
  const retryPage = newsLoad ? updateNews : updatePublicData;
  useEffect(() => {
    if (isGuestStatisticsOnly) {
      // ログイン通知や他画面への移動に備え、全体取得の開始フラグは変更しない。
      if (didStart.current || didStartStatistics.current) return;
      didStartStatistics.current = true;
      if (startupCachedAt === null || !isPublicDataCacheFresh({ "cached-at": startupCachedAt, data: publicData })
        || publicData.statisticsUnavailable === true) {
        void updateStatistics();
      }
      return;
    }
    if (isNewsOnly) {
      if (didStart.current || didStartNews.current) return;
      didStartNews.current = true;
      if (startupCachedAt === null || !isPublicDataCacheFresh({ "cached-at": startupCachedAt, data: publicData })) {
        void updateNews(false);
      }
      return;
    }
    if (isToolsOnly) {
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
    } else if (!didStartStatistics.current && publicData.statisticsUnavailable === true) {
      void updateStatistics();
    }
  }, [isGuestStatisticsOnly, isNewsOnly, updateNews, isToolsOnly, retryTools, shouldLoad, startupCachedAt, hasPublicData, load.status, publicData, updatePublicData, updateStatistics]);

  const toolsRoster = {
    players: tools.players ?? (hasPublicData ? publicData.players : undefined),
    error: tools.error,
    retry: retryTools,
  };
  return { toolsRoster, publicData, hasPublicData, hasPageData, retryPage, isLoadingData, isRefreshing, dataError, updatePublicData, isRetryingStatistics, updateStatistics };
}
