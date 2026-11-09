/** ナビゲーションやフッターから表示できる公開画面キーです。 */
export type PageKey =
  | "home"
  | "league-guide"
  | "news"
  | "ranking"
  | "tournament-history"
  | "statistics"
  | "battle-analysis"
  | "personal-results"
  | "tools"
  | "terms"
  | "privacy"
  | "about"
  | "contact";

export interface NavigationProps {
  currentPage: PageKey;
  isOpen: boolean;
  isSignedIn: boolean;
  onClose: () => void;
  onNavigate: (page: PageKey) => void;
}
