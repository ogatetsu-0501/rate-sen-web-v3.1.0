import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  ALL_PAGE_KEYS,
  APP_NAME,
  BRAND_LOGO_PATH,
  PAGE_ENGLISH_LABELS,
  PAGE_LABELS,
} from "./constants";
import { HomeView } from "./features/home/HomeView";
import { LegalView } from "./features/legal/LegalView";
import { LeagueGuideView } from "./features/league-guide/LeagueGuideView";
import { Navigation, PUBLIC_NAVIGATION_ID } from "./features/navigation/Navigation";
import { NewsView } from "./features/news/NewsView";
import type { PageKey } from "./features/navigation/types";
import { RankingView } from "./features/ranking/RankingView";
import type { StatisticsViewerContext } from "./features/statistics/types";
import { TournamentHistoryView } from "./features/tournament-history/TournamentHistoryView";
import { observePublicUser } from "./lib/firebase/auth";
import { usePublicPageData } from "./app/usePublicPageData";
import { PublicErrorNotice } from "./components/PublicErrorNotice";
import { PublicLoadingPanel } from "./components/PublicLoadingPanel";

const PersonalResultsView = lazy(async () => {
  const module = await import("./features/personal-results/PersonalResultsView");
  return { default: module.PersonalResultsView };
});

const ToolsView = lazy(async () => {
  const module = await import("./features/tools/ToolsView");
  return { default: module.ToolsView };
});

const BattleAnalysisView = lazy(async () => {
  const module = await import("./features/battle-analysis/BattleAnalysisView");
  return { default: module.BattleAnalysisView };
});

const StatisticsView = lazy(async () => {
  const module = await import("./features/statistics/StatisticsView");
  return { default: module.StatisticsView };
});

/** URLハッシュから表示ページを決定します。 */
function initialPage(): PageKey {
  const hashValue = window.location.hash.replace("#", "");
  return ALL_PAGE_KEYS.find((page) => page === hashValue) ?? "home";
}

function currentHistoryEntryKey(): string | undefined {
  const navigation = "navigation" in window ? window.navigation : undefined;
  if (!navigation || typeof navigation !== "object" || !("currentEntry" in navigation)) return undefined;
  const entry = navigation.currentEntry;
  if (!entry || typeof entry !== "object" || !("key" in entry)) return undefined;
  return typeof entry.key === "string" && entry.key ? entry.key : undefined;
}

export default function App() {
  const [currentPage, setCurrentPage] = useState<PageKey>(initialPage);
  const [isNavigationOpen, setIsNavigationOpen] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const isLegalPage = currentPage === "terms" || currentPage === "privacy" || currentPage === "about" || currentPage === "contact";
  // 未ログインの対戦分析・マイページは公開データを使いません。
  const isGuestOnlyPage = !authUser && (currentPage === "battle-analysis" || currentPage === "personal-results");
  const isGuestStatisticsPage = currentPage === "statistics" && !authUser;
  const shouldLoadPublicData = currentPage !== "tools" && currentPage !== "league-guide" && !isLegalPage && !isGuestOnlyPage;
  const publicDataScope = currentPage === "tools" || currentPage === "news" ? currentPage
    : isGuestStatisticsPage ? "guest-statistics" : "bundle";
  const { toolsRoster, publicData, hasPublicData, hasPageData, retryPage, isLoadingData, isRefreshing, dataError, updatePublicData, isRetryingStatistics, updateStatistics } =
    usePublicPageData(shouldLoadPublicData, publicDataScope);
  const usesPublishedData = currentPage === "ranking" || currentPage === "tournament-history"
    || currentPage === "news" || currentPage === "statistics";
  const [firebaseError, setFirebaseError] = useState("");
  const [homeAnimationKey, setHomeAnimationKey] = useState(0);
  const previousPageRef = useRef<PageKey>(currentPage);
  const newsMoreButtonRef = useRef<HTMLButtonElement>(null);
  const newsReturnEntryKey = useRef<string | undefined>(undefined);
  const shouldRestoreNewsFocus = useRef(false);
  const navigationTriggerRef = useRef<HTMLButtonElement>(null);
  const closeNavigation = useCallback(() => {
    setIsNavigationOpen(false);
    navigationTriggerRef.current?.focus();
  }, []);

  const playerNames = useMemo(() => new Map(
    publicData.players.players.map((player) => [player["player-id"], player["public-name"]]),
  ), [publicData.players.players]);
  const { parts, ranking, tournaments } = publicData;
  const statisticsViewer = useMemo<StatisticsViewerContext | null>(() => authUser ? {
    user: authUser,
    parts,
    ranking,
    tournaments: tournaments.tournaments,
    revision: tournaments["publish-revision"],
    playerNames,
  } : null, [authUser, parts, ranking, tournaments, playerNames]);

  useEffect(() => {
    try {
      return observePublicUser(setAuthUser);
    } catch (caughtError) {
      setFirebaseError(caughtError instanceof Error ? caughtError.message : "ログイン機能を初期化できませんでした。");
      return undefined;
    }
  }, []);

  const changePage = useCallback((nextPage: PageKey) => {
    const previousPage = previousPageRef.current;
    const hasEnteredHome = previousPage !== "home" && nextPage === "home";
    if (hasEnteredHome) {
      setHomeAnimationKey((key) => key + 1);
    }
    previousPageRef.current = nextPage;
    setCurrentPage(nextPage);
  }, []);

  useEffect(() => {
    // ブラウザの戻る・進むでも画面表示とURLを同期します。
    function handleHashChange() {
      const nextPage = initialPage();
      const precedingPage = previousPageRef.current;
      if (nextPage === "home" && precedingPage === "news" && newsReturnEntryKey.current !== undefined
        && currentHistoryEntryKey() === newsReturnEntryKey.current) {
        shouldRestoreNewsFocus.current = true;
      }
      if (nextPage !== "news") newsReturnEntryKey.current = undefined;
      changePage(nextPage);
      setIsNavigationOpen(false);
      window.scrollTo({ top: 0, behavior: "auto" });
    }

    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, [changePage]);

  const handleNavigate = useCallback((page: PageKey) => {
    newsReturnEntryKey.current = undefined;
    changePage(page);
    window.location.hash = page === "home" ? "" : page;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [changePage]);

  const handleOpenNewsFromHome = useCallback(() => {
    const homeEntryKey = currentHistoryEntryKey();
    handleNavigate("news");
    newsReturnEntryKey.current = homeEntryKey;
  }, [handleNavigate]);

  useEffect(() => {
    if (currentPage !== "home" || !shouldRestoreNewsFocus.current) return;
    shouldRestoreNewsFocus.current = false;
    const button = newsMoreButtonRef.current;
    if (button && !button.disabled) button.focus({ preventScroll: true });
  }, [currentPage]);

  function renderCurrentPage() {
    if (currentPage === "home") {
      return (
        <HomeView
          animationKey={homeAnimationKey}
          notices={publicData.notices.notices}
          ranking={publicData.ranking}
          tournaments={publicData.tournaments.tournaments}
          statistics={publicData.statistics}
          playerNames={playerNames}
          onNavigate={handleNavigate}
          onOpenNews={handleOpenNewsFromHome}
          newsMoreButtonRef={newsMoreButtonRef}
        />
      );
    }
    if (currentPage === "league-guide") {
      return <LeagueGuideView />;
    }
    if (currentPage === "news") {
      return <NewsView notices={publicData.notices.notices} />;
    }
    if (currentPage === "tournament-history") {
      return (
        <TournamentHistoryView
          tournaments={publicData.tournaments.tournaments}
          catalogVersion={publicData.tournaments["publish-revision"] ?? publicData.tournaments["generated-at"]}
          playerNames={playerNames}
        />
      );
    }
    if (currentPage === "statistics") {
      const isStatisticsUnavailable = publicData.statisticsUnavailable === true;
      const hasPreviousStatistics = !!publicData.statistics["generated-at"];
      return (
        <>
          {isStatisticsUnavailable && (
            <div className="data-panel">
              <PublicErrorNotice
                message={hasPreviousStatistics
                  ? "公開統計を更新できませんでした。前回取得した統計を表示しています。"
                  : "公開統計を読み込めませんでした。"}
                retry={{
                  disabled: isRefreshing || isRetryingStatistics,
                  label: isRetryingStatistics ? "統計を読み込んでいます…" : "統計の読み込みを再試行",
                  onClick: () => void updateStatistics(),
                }}
              />
            </div>
          )}
          {(!isStatisticsUnavailable || hasPreviousStatistics) && <Suspense fallback={<PublicLoadingPanel message="統計を準備しています…" />}>
            <StatisticsView
              statistics={publicData.statistics}
              viewer={statisticsViewer}
            />
          </Suspense>}
        </>
      );
    }
    if (currentPage === "battle-analysis") {
      return (
        <Suspense fallback={<PublicLoadingPanel message="対戦分析を準備しています…" />}>
          <BattleAnalysisView
            user={authUser}
            parts={publicData.parts}
            onOpenLogin={() => handleNavigate("personal-results")}
          />
        </Suspense>
      );
    }
    if (currentPage === "tools") {
      return (
        <Suspense fallback={<PublicLoadingPanel message="ツールを準備しています…" />}>
          <ToolsView roster={toolsRoster} />
        </Suspense>
      );
    }
    if (currentPage === "personal-results") {
      return (
        <Suspense fallback={<PublicLoadingPanel message="マイページを準備しています…" />}>
          <PersonalResultsView firebaseError={firebaseError} publicData={publicData} user={authUser} />
        </Suspense>
      );
    }
    if (isLegalPage) {
      return <LegalView page={currentPage} />;
    }
    return <RankingView ranking={publicData.ranking} playerNames={playerNames} />;
  }

  function renderMainContent() {
    if (usesPublishedData && !((currentPage === "news" || isGuestStatisticsPage) ? hasPageData : hasPublicData) && dataError) {
      return (
        <div className="data-panel">
          <PublicErrorNotice message={dataError}
            retry={{ label: "読み込みを再試行", onClick: () => void retryPage(true) }} />
        </div>
      );
    }
    return (
      <>
        {usesPublishedData && !!dataError && <PublicErrorNotice message={dataError} />}
        {usesPublishedData && isLoadingData
          ? <PublicLoadingPanel message="公開データを読み込んでいます…" />
          : renderCurrentPage()}
      </>
    );
  }

  return (
    <div className="app-shell">
      <header className="site-header">
        <button
          className="site-brand"
          type="button"
          aria-label={`${APP_NAME} トップへ`}
          onClick={() => {
            handleNavigate("home");
            setIsNavigationOpen(false);
          }}
        >
          <img src={BRAND_LOGO_PATH} alt={APP_NAME} />
        </button>

        <div className="site-header__right">
          <div className="site-header__page" aria-live="polite">
            <strong>{PAGE_ENGLISH_LABELS[currentPage]}</strong>
            <span>{PAGE_LABELS[currentPage]}</span>
          </div>

          {!isNavigationOpen && (currentPage === "news" || currentPage === "ranking" || currentPage === "tournament-history" || currentPage === "statistics") && (
            <button
              className="refresh-button"
              type="button"
              aria-label={isRefreshing ? "公開データを更新中" : "公開データを更新"}
              title="公開データを更新"
              disabled={isRefreshing}
              onClick={() => void updatePublicData(true)}
            >
              <span aria-hidden="true">↻</span>
              <span className="refresh-button__label">{isRefreshing ? "SYNCING" : "SYNC"}</span>
            </button>
          )}

          <button
            className={`menu-trigger${isNavigationOpen ? " menu-trigger--open" : ""}`}
            type="button"
            aria-label={isNavigationOpen ? "メニューを閉じる" : "メニューを開く"}
            ref={navigationTriggerRef}
            aria-expanded={isNavigationOpen}
            aria-controls={PUBLIC_NAVIGATION_ID}
            onClick={() => setIsNavigationOpen((isOpen) => !isOpen)}
          >
            <span className="menu-trigger__label">{isNavigationOpen ? "CLOSE" : "MENU"}</span>
            <span className="menu-trigger__icon" aria-hidden="true">
              <span /><span /><span />
            </span>
          </button>
        </div>
      </header>

      <Navigation
        currentPage={currentPage}
        isOpen={isNavigationOpen}
        isSignedIn={!!authUser}
        onClose={closeNavigation}
        onNavigate={handleNavigate}
      />

      <main className="main-content" inert={isNavigationOpen}>
        {renderMainContent()}
      </main>

      {currentPage !== "home" && (
        <footer className="site-footer" inert={isNavigationOpen}>
          <div className="site-footer__brand">
            <strong>{APP_NAME}</strong>
            <span>RATING BATTLE</span>
          </div>
          <nav className="site-footer__links" aria-label="サイト情報">
            <a href="#terms">{PAGE_LABELS.terms}</a>
            <a href="#privacy">{PAGE_LABELS.privacy}</a>
            <a href="#about">{PAGE_LABELS.about}</a>
            <a href="#contact">{PAGE_LABELS.contact}</a>
          </nav>
          <p>© 2026 BEYRate</p>
        </footer>
      )}
    </div>
  );
}
