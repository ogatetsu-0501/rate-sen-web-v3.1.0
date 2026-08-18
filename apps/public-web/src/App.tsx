import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { User } from "firebase/auth";
import { APP_NAME, PAGE_LABELS } from "./constants";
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

function initialPage(): PageKey {
  const hashValue = window.location.hash.replace("#", "");
  if (hashValue === "tournament-history" || hashValue === "personal-results") {
    return hashValue;
  }
  return "ranking";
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

  function handleNavigate(page: PageKey) {
    setCurrentPage(page);
    window.location.hash = page === "ranking" ? "" : page;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderCurrentPage() {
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
      <header className="topbar">
        <button className="menu-button" type="button" aria-label="メニューを開く" aria-expanded={isNavigationOpen} onClick={() => setIsNavigationOpen(true)}>
          <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
        </button>
        <div className="topbar__brand"><span className="topbar__brand-mark" aria-hidden="true">R</span><span>{APP_NAME}</span></div>
        <span className="topbar__page">{PAGE_LABELS[currentPage]}</span>
        <div className="topbar__actions">
          {currentPage !== "personal-results" && (
            <button className="topbar__refresh" type="button" disabled={isRefreshing} onClick={() => void updatePublicData(true)}>{isRefreshing ? "更新中" : "更新"}</button>
          )}
          <button className="topbar__login" type="button" onClick={() => handleNavigate("personal-results")}>{authUser ? "マイページ" : "ログイン"}</button>
        </div>
      </header>

      <Navigation currentPage={currentPage} isOpen={isNavigationOpen} onClose={() => setIsNavigationOpen(false)} onNavigate={handleNavigate} />

      <main className="main-content">
        {!!dataError && currentPage !== "personal-results" && <p className="global-error" role="alert">{dataError}</p>}
        {isLoadingData && currentPage !== "personal-results"
          ? <div className="data-panel loading-state" role="status">公開データを読み込んでいます…</div>
          : renderCurrentPage()}
      </main>

      <footer className="site-footer"><span>{APP_NAME}</span><span>Glicko-2 Rating</span></footer>
    </div>
  );
}
