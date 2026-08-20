import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  APP_NAME,
  BRAND_LOGO_PATH,
  PAGE_ENGLISH_LABELS,
  PAGE_LABELS,
} from "./constants";
import { HomeView } from "./features/home/HomeView";
import { Navigation } from "./features/navigation/Navigation";
import type { PageKey } from "./features/navigation/types";
import { RankingView } from "./features/ranking/RankingView";
import { TournamentHistoryView } from "./features/tournament-history/TournamentHistoryView";
import { observePublicUser } from "./lib/firebase";
import {
  isPublicDataCacheFresh,
  readPublicDataCache,
  refreshPublicData,
  type PublicDataBundle,
} from "./lib/publicData";

const EMPTY_PUBLIC_DATA: PublicDataBundle = {
  players: { version: 1, "generated-at": "", players: [] },
  ranking: [],
  "rating-state": { version: 1, "last-tournament-id": "", "updated-at": "", players: {} },
  parts: { version: 1, "updated-at": "", categories: [], parts: [] },
  tournaments: { version: 1, "generated-at": "", tournaments: [] },
};

const PersonalResultsView = lazy(async () => {
  const module = await import("./features/personal-results/PersonalResultsView");
  return { default: module.PersonalResultsView };
});

/** URLハッシュから表示ページを決定します。 */
function initialPage(): PageKey {
  const hashValue = window.location.hash.replace("#", "");
  if (hashValue === "ranking" || hashValue === "tournament-history" || hashValue === "personal-results") {
    return hashValue;
  }
  return "home";
}

/** 公開データは静的JSON、マイページはAuthと復号鍵の取得だけFirestoreを利用します。 */
export default function App() {
  const initialCache = readPublicDataCache();
  const [currentPage, setCurrentPage] = useState<PageKey>(initialPage);
  const [isNavigationOpen, setIsNavigationOpen] = useState(false);
  const [publicData, setPublicData] = useState<PublicDataBundle>(initialCache?.data ?? EMPTY_PUBLIC_DATA);
  const [isLoadingData, setIsLoadingData] = useState(!initialCache);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [dataError, setDataError] = useState("");
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [firebaseError, setFirebaseError] = useState("");
  const [homeAnimationKey, setHomeAnimationKey] = useState(0);
  const previousPageRef = useRef<PageKey>(currentPage);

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
      return <HomeView animationKey={homeAnimationKey} />;
    }
    if (currentPage === "tournament-history") {
      return <TournamentHistoryView tournaments={publicData.tournaments.tournaments} playerNames={playerNames} />;
    }
    if (currentPage === "personal-results") {
      return (
        <Suspense fallback={<div className="data-panel loading-state" role="status">マイページを準備しています…</div>}>
          <PersonalResultsView firebaseError={firebaseError} publicData={publicData} />
        </Suspense>
      );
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

          {!isNavigationOpen && currentPage !== "personal-results" && currentPage !== "home" && (
            <button className="refresh-button" type="button" disabled={isRefreshing} onClick={() => void updatePublicData(true)}>
              <span aria-hidden="true">↻</span>
              <span className="refresh-button__label">{isRefreshing ? "SYNCING" : "SYNC"}</span>
            </button>
          )}

          <button
            className={`menu-trigger${isNavigationOpen ? " menu-trigger--open" : ""}`}
            type="button"
            aria-label={isNavigationOpen ? "メニューを閉じる" : "メニューを開く"}
            aria-expanded={isNavigationOpen}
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
        onClose={() => setIsNavigationOpen(false)}
        onNavigate={handleNavigate}
      />

      <main className="main-content">
        {!!dataError && currentPage !== "personal-results" && currentPage !== "home" && <p className="global-error" role="alert">{dataError}</p>}
        {isLoadingData && currentPage !== "personal-results" && currentPage !== "home"
          ? <div className="data-panel loading-state" role="status">公開データを読み込んでいます…</div>
          : renderCurrentPage()}
      </main>

      {currentPage !== "home" && (
        <footer className="site-footer">
          <div className="site-footer__brand">
            <strong>{APP_NAME}</strong>
            <span>RATING BATTLE</span>
          </div>
          <p>Glicko-2 Rating System</p>
        </footer>
      )}
    </div>
  );
}
