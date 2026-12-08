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
import { TournamentHistoryView } from "./features/tournament-history/TournamentHistoryView";
import { observePublicUser } from "./lib/firebase";
import {
  isPublicDataCacheFresh,
  readPublicDataCache,
  emptyStatisticsData,
  refreshPublicData,
  type PublicDataBundle,
} from "./lib/publicData";

const EMPTY_PUBLIC_DATA: PublicDataBundle = {
  players: { version: 1, "generated-at": "", players: [] },
  ranking: [],
  "rating-state": { version: 1, "last-tournament-id": "", "updated-at": "", players: {} },
  parts: { version: 1, "updated-at": "", categories: [], parts: [] },
  tournaments: { version: 1, "generated-at": "", tournaments: [] },
  notices: { version: 1, "generated-at": "", notices: [] },
  statistics: emptyStatisticsData(),
};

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

export default function App() {
  const [currentPage, setCurrentPage] = useState<PageKey>(initialPage);
  const [isNavigationOpen, setIsNavigationOpen] = useState(false);
  const [publicData, setPublicData] = useState<PublicDataBundle>(() => readPublicDataCache()?.data ?? EMPTY_PUBLIC_DATA);
  const [isLoadingData, setIsLoadingData] = useState(() => publicData === EMPTY_PUBLIC_DATA);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dataError, setDataError] = useState("");
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [firebaseError, setFirebaseError] = useState("");
  const [homeAnimationKey, setHomeAnimationKey] = useState(0);
  const previousPageRef = useRef<PageKey>(currentPage);
  const navigationTriggerRef = useRef<HTMLButtonElement>(null);
  const closeNavigation = useCallback(() => {
    setIsNavigationOpen(false);
    navigationTriggerRef.current?.focus();
  }, []);

  const playerNames = useMemo(() => new Map(
    publicData.players.players.map((player) => [player["player-id"], player["public-name"]]),
  ), [publicData.players.players]);

  async function updatePublicData(isManualRefresh: boolean): Promise<void> {
    setDataError("");
    if (isManualRefresh) {
      setIsRefreshing(true);
    }
    try {
      setPublicData(await refreshPublicData());
    } catch (caughtError) {
      setDataError(caughtError instanceof Error ? caughtError.message : "公開データを取得できませんでした。");
    } finally {
      setIsLoadingData(false);
      setIsRefreshing(false);
    }
  }

  useEffect(() => {
    const cache = readPublicDataCache();
    if (!cache || !isPublicDataCacheFresh(cache)) {
      void updatePublicData(false);
    } else {
      setIsLoadingData(false);
    }
  }, []);

  useEffect(() => {
    try {
      return observePublicUser(setAuthUser);
    } catch (caughtError) {
      setFirebaseError(caughtError instanceof Error ? caughtError.message : "ログイン機能を初期化できませんでした。");
      return undefined;
    }
  }, []);

  function changePage(nextPage: PageKey) {
    const previousPage = previousPageRef.current;
    const hasEnteredHome = previousPage !== "home" && nextPage === "home";
    if (hasEnteredHome) {
      setHomeAnimationKey((key) => key + 1);
    }
    previousPageRef.current = nextPage;
    setCurrentPage(nextPage);
  }

  useEffect(() => {
    // ブラウザの戻る・進むでも画面表示とURLを同期します。
    function handleHashChange() {
      changePage(initialPage());
      setIsNavigationOpen(false);
      window.scrollTo({ top: 0, behavior: "auto" });
    }

    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  function handleNavigate(page: PageKey) {
    changePage(page);
    window.location.hash = page === "home" ? "" : page;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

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
          onOpenNews={() => handleNavigate("news")}
          onNavigate={handleNavigate}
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
      return <TournamentHistoryView tournaments={publicData.tournaments.tournaments} playerNames={playerNames} />;
    }
    if (currentPage === "statistics") {
      return (
        <Suspense fallback={<div className="data-panel loading-state" role="status">統計を準備しています…</div>}>
          <StatisticsView
            statistics={publicData.statistics}
            viewer={authUser ? {
              user: authUser,
              parts: publicData.parts,
              ranking: publicData.ranking,
              tournaments: publicData.tournaments.tournaments,
              revision: publicData.tournaments["publish-revision"],
              playerNames,
            } : null}
          />
        </Suspense>
      );
    }
    if (currentPage === "battle-analysis") {
      return (
        <Suspense fallback={<div className="data-panel loading-state" role="status">対戦分析を準備しています…</div>}>
          <BattleAnalysisView
            key={authUser?.uid ?? "guest"}
            user={authUser}
            parts={publicData.parts}
            onOpenLogin={() => handleNavigate("personal-results")}
          />
        </Suspense>
      );
    }
    if (currentPage === "tools") {
      return (
        <Suspense fallback={<div className="data-panel loading-state" role="status">ツールを準備しています…</div>}>
          <ToolsView publicData={publicData} />
        </Suspense>
      );
    }
    if (currentPage === "personal-results") {
      return (
        <Suspense fallback={<div className="data-panel loading-state" role="status">マイページを準備しています…</div>}>
          <PersonalResultsView firebaseError={firebaseError} publicData={publicData} user={authUser} />
        </Suspense>
      );
    }
    if (currentPage === "terms" || currentPage === "privacy" || currentPage === "about" || currentPage === "contact") {
      return <LegalView page={currentPage} />;
    }
    return <RankingView ranking={publicData.ranking} playerNames={playerNames} />;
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

      <main className="main-content">
        {!!dataError && (currentPage === "ranking" || currentPage === "tournament-history" || currentPage === "news" || currentPage === "statistics") && (
          <p className="global-error" role="alert">{dataError}</p>
        )}
        {isLoadingData && (currentPage === "ranking" || currentPage === "tournament-history" || currentPage === "statistics")
          ? <div className="data-panel loading-state" role="status">公開データを読み込んでいます…</div>
          : renderCurrentPage()}
      </main>

      {currentPage !== "home" && (
        <footer className="site-footer">
          <div className="site-footer__brand">
            <strong>{APP_NAME}</strong>
            <span>RATING BATTLE</span>
          </div>
          <nav className="site-footer__links" aria-label="サイト情報">
            <a href="#terms">利用規約</a>
            <a href="#privacy">プライバシーポリシー</a>
            <a href="#about">このサイトについて</a>
            <a href="#contact">お問い合わせ</a>
          </nav>
          <p>© 2026 BEYRate</p>
        </footer>
      )}
    </div>
  );
}
