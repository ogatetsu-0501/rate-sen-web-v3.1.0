/** ナビゲーションで利用する画面キーです。 */
export type PageKey = "home" | "ranking" | "tournament-history" | "personal-results";

export interface NavigationProps {
  currentPage: PageKey;
  isOpen: boolean;
  isSignedIn: boolean;
  onClose: () => void;
  onNavigate: (page: PageKey) => void;
}
